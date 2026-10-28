package main

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

type CreateScanPayload struct {
	UserID string `json:"user_id" validate:"required"`
	// Key is the signature from the scanned person code's k parameter.
	Key      string `json:"key"`
	ScanType string `json:"scan_type" validate:"required"`
}

// errPersonCodeNotRecognized answers a scan whose code HARP didn't sign: a
// forged code, a mistyped ID, or an image saved before codes were signed.
var errPersonCodeNotRecognized = errors.New("QR code not recognized: ask them to open their code in HARP")

type ScanTypesResponse struct {
	ScanTypes []store.ScanType `json:"scan_types"`
}

type ScansResponse struct {
	Scans []store.Scan `json:"scans"`
}

type ScanStatsResponse struct {
	Stats []store.ScanStat `json:"stats"`
}

type UpdateScanTypesPayload struct {
	ScanTypes []store.ScanType `json:"scan_types" validate:"required,dive"`
}

type CreateScanResponse struct {
	*store.Scan
	MealGroup *string `json:"meal_group,omitempty"`
	// Balance is the user's remaining points; populated only for shop scans.
	Balance *int `json:"balance,omitempty"`
	// Person is who was scanned, so staff can match the code to the face.
	Person *ScannedPerson `json:"person,omitempty"`
}

type ScannedPerson struct {
	Name     string  `json:"name"`
	PhotoURL *string `json:"photo_url,omitempty"`
}

// getScanTypesHandler returns all configured scan types
//
//	@Summary		Get scan types (Admin)
//	@Description	Returns all configured scan types for the hackathon
//	@Tags			admin/scans
//	@Produce		json
//	@Success		200	{object}	ScanTypesResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/scans/types [get]
func (app *application) getScanTypesHandler(w http.ResponseWriter, r *http.Request) {
	scanTypes, err := app.store.Settings.GetScanTypes(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScanTypesResponse{ScanTypes: scanTypes}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createScanHandler records a scan for a user
//
//	@Summary		Create a scan (Admin)
//	@Description	Records a scan for a user. key must be the signature from the scanned person code's k parameter, or the scan is refused before anything is looked up. Validates scan type exists and is active. Check-in scans require the user to be accepted and, unless the check_in_requires_rsvp setting is off, to have confirmed their RSVP; hackers promoted from the walk-in queue are exempt from the RSVP requirement. Non-check_in scans require the user to have checked in first. Shop scans deduct the type's points from the user's balance and are repeatable. A successful scan returns the person's name and photo when they can be looked up.
//	@Tags			admin/scans
//	@Accept			json
//	@Produce		json
//	@Param			scan	body		CreateScanPayload	true	"Scan to create"
//	@Success		201		{object}	CreateScanResponse
//	@Failure		400		{object}	object{error=string}	"Invalid body or scan type, or a QR code HARP didn't sign"
//	@Failure		401		{object}	object{error=string}
//	@Failure		402		{object}	object{error=string}	"Insufficient points for shop scan"
//	@Failure		403		{object}	object{error=string}	"Not accepted, RSVP not confirmed, or not yet checked in"
//	@Failure		409		{object}	object{error=string}	"Already scanned for this type"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/scans [post]
func (app *application) createScanHandler(w http.ResponseWriter, r *http.Request) {
	var req CreateScanPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if !validPersonCode(app.config.auth.scanCodeKey, req.UserID, req.Key) {
		app.badRequestResponse(w, r, errPersonCodeNotRecognized)
		return
	}

	// Get scan types from settings
	scanTypes, err := app.store.Settings.GetScanTypes(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	// Find the requested scan type
	var found *store.ScanType
	for i := range scanTypes {
		if scanTypes[i].Name == req.ScanType {
			found = &scanTypes[i]
			break
		}
	}

	if found == nil {
		app.badRequestResponse(w, r, errors.New("invalid scan type: "+req.ScanType))
		return
	}

	if !found.IsActive {
		app.badRequestResponse(w, r, errors.New("scan type is not active: "+req.ScanType))
		return
	}

	// Loaded up front only for walk-ins; scannedPerson loads it otherwise.
	var scannedUser *store.User

	// Walk-in scan: skip check-in prerequisite, enqueue user, send queued email.
	if found.Category == store.ScanCategoryWalkIn {
		scannedUser, err = app.store.Users.GetByID(r.Context(), req.UserID)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				app.notFoundResponse(w, r, errors.New("user not found"))
				return
			}
			app.internalServerError(w, r, err)
			return
		}

		inserted, position, err := app.store.WalkIns.Enqueue(r.Context(), req.UserID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if inserted {
			go func() {
				if err := app.mailer.SendWalkInQueuedEmail(scannedUser.Email, position); err != nil {
					app.requestLogger(r).Errorw("failed to send walk-in queued email", "error", err)
				}
			}()
		}
	} else if found.Category != store.ScanCategoryCheckIn {
		// Non-walk-in, non-check-in scans require the user to have checked in first.
		var checkInTypes []string
		for _, st := range scanTypes {
			if st.Category == store.ScanCategoryCheckIn {
				checkInTypes = append(checkInTypes, st.Name)
			}
		}

		hasCheckIn, err := app.store.Scans.HasCheckIn(r.Context(), req.UserID, checkInTypes)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if !hasCheckIn {
			app.forbiddenMessageResponse(w, r, errors.New("user must check in before claiming items"))
			return
		}
	} else {
		// Check-in scan: the hacker must be accepted AND have claimed their spot,
		// since capacity and catering are planned off the RSVP-confirmed count.

		// Answer a re-scan as a duplicate before judging eligibility, so someone
		// already inside the building is never turned away by a gate that did not
		// exist when they checked in. Scoping to the requested type mirrors the
		// uq_scans_user_scan_type_once index that Scans.Create relies on.
		alreadyCheckedIn, err := app.store.Scans.HasCheckIn(r.Context(), req.UserID, []string{req.ScanType})
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if alreadyCheckedIn {
			app.conflictResponse(w, r, errors.New("user already checked in"))
			return
		}

		eligibility, err := app.store.Application.GetCheckInEligibility(r.Context(), req.UserID)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				app.forbiddenMessageResponse(w, r, errors.New("no application on file — this hacker never applied"))
				return
			}
			app.internalServerError(w, r, err)
			return
		}

		if eligibility.Status != store.StatusAccepted {
			app.forbiddenMessageResponse(w, r, fmt.Errorf("not accepted (status: %s)", eligibility.Status))
			return
		}

		// A promoted walk-in never answers the RSVP form — being promoted at the
		// door is their claim on a spot.
		if eligibility.RSVPStatus != store.RSVPConfirmed && !eligibility.PromotedWalkIn {
			requiresRSVP, err := app.store.Settings.GetCheckInRequiresRSVP(r.Context())
			if err != nil {
				app.internalServerError(w, r, err)
				return
			}
			if requiresRSVP {
				if eligibility.RSVPStatus == store.RSVPDeclined {
					app.forbiddenMessageResponse(w, r, errors.New("rsvp declined — hacker gave up their spot"))
				} else {
					app.forbiddenMessageResponse(w, r, errors.New("rsvp not confirmed — hacker never claimed their spot"))
				}
				return
			}
		}
	}

	admin := getUserFromContext(r.Context())

	scan := &store.Scan{
		UserID:    req.UserID,
		ScanType:  req.ScanType,
		ScannedBy: &admin.ID,
		Points:    found.Points,
	}

	var balance *int
	if found.Category == store.ScanCategoryShop {
		// Shop scans spend points: negate the configured cost and let the
		// store verify the balance atomically.
		scan.Points = -found.Points

		newBalance, err := app.store.Scans.CreatePurchase(r.Context(), scan)
		if err != nil {
			if errors.Is(err, store.ErrInsufficientPoints) {
				writeJSONError(w, http.StatusPaymentRequired,
					fmt.Sprintf("insufficient points: balance is %d, %s costs %d", newBalance, found.DisplayName, found.Points))
				return
			}
			if errors.Is(err, store.ErrNotFound) {
				app.notFoundResponse(w, r, errors.New("user not found"))
				return
			}
			app.internalServerError(w, r, err)
			return
		}
		balance = &newBalance
	} else if err := app.store.Scans.Create(r.Context(), scan); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, errors.New("user already scanned for: "+req.ScanType))
			return
		}
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("user not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	var mealGroup *string
	if found.Category == store.ScanCategoryCheckIn {
		mealGroup = app.assignMealGroup(r.Context(), req.UserID)
	} else {
		mealGroup, err = app.store.Application.GetMealGroupByUserID(r.Context(), req.UserID)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			app.requestLogger(r).Warnw("failed to fetch meal group for scan response", "user_id", req.UserID, "error", err)
		}
	}

	response := CreateScanResponse{
		Scan:      scan,
		MealGroup: mealGroup,
		Balance:   balance,
		Person:    app.scannedPerson(r, req.UserID, scannedUser),
	}

	if err := app.jsonResponse(w, http.StatusCreated, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// scannedPerson names who a recorded scan was for, from their application
// (their email when they never applied, like most walk-ins). The scan already
// stands, so a failed lookup only leaves the person off the response.
func (app *application) scannedPerson(r *http.Request, userID string, user *store.User) *ScannedPerson {
	ctx := r.Context()
	if user == nil {
		var err error
		if user, err = app.store.Users.GetByID(ctx, userID); err != nil {
			app.requestLogger(r).Warnw("failed to load scanned user", "user_id", userID, "error", err)
			return nil
		}
	}

	person := &ScannedPerson{
		Name:     user.Email,
		PhotoURL: app.photoThumbURL(ctx, user.PhotoPath, user.ProfilePictureURL),
	}
	application, err := app.store.Application.GetByUserID(ctx, userID)
	switch {
	case err == nil:
		if name := hackerName(application); name != "" {
			person.Name = name
		}
	case !errors.Is(err, store.ErrNotFound):
		app.requestLogger(r).Warnw("failed to load scanned user's name", "user_id", userID, "error", err)
	}
	return person
}

func (app *application) assignMealGroup(ctx context.Context, userID string) *string {
	groups, err := app.store.Settings.GetMealGroups(ctx)
	if err != nil {
		app.loggerFromContext(ctx).Warnw("failed to fetch meal groups for assignment", "error", err)
		return nil
	}

	if len(groups) == 0 {
		return nil
	}

	hackerApp, err := app.store.Application.GetByUserID(ctx, userID)
	if err != nil {
		// If the user doesn't have an application, we can't assign a group
		if !errors.Is(err, store.ErrNotFound) {
			app.loggerFromContext(ctx).Warnw("failed to fetch application for meal group assignment", "user_id", userID, "error", err)
		}
		return nil
	}

	if hackerApp.MealGroup != nil {
		return hackerApp.MealGroup // Already assigned
	}

	selectedGroup := groups[rand.Intn(len(groups))]

	assigned, err := app.store.Application.SetMealGroup(ctx, hackerApp.ID, selectedGroup)
	if err != nil {
		app.loggerFromContext(ctx).Warnw("failed to set meal group on application", "app_id", hackerApp.ID, "error", err)
		return nil
	}

	return assigned
}

// getUserScansHandler returns all scan records for a specified user
//
//	@Summary		Get scans for a user (Admin)
//	@Description	Returns all scan records for the specified user, ordered by most recent first
//	@Tags			admin/scans
//	@Produce		json
//	@Param			userID	path		string	true	"User ID"
//	@Success		200		{object}	ScansResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/scans/user/{userID} [get]
func (app *application) getUserScansHandler(w http.ResponseWriter, r *http.Request) {
	userID := chi.URLParam(r, "userID")
	if userID == "" {
		app.badRequestResponse(w, r, errors.New("missing userID parameter"))
		return
	}

	scans, err := app.store.Scans.GetByUserID(r.Context(), userID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScansResponse{Scans: scans}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getScanStatsHandler returns aggregate scan counts grouped by scan type
//
//	@Summary		Get scan statistics (Admin)
//	@Description	Returns aggregate scan counts grouped by scan type
//	@Tags			admin/scans
//	@Produce		json
//	@Success		200	{object}	ScanStatsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/scans/stats [get]
func (app *application) getScanStatsHandler(w http.ResponseWriter, r *http.Request) {
	stats, err := app.store.Scans.GetStats(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScanStatsResponse{Stats: stats}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// rebalanceScanStatsHandler recomputes the scan_stats counter cache from the scans table
//
//	@Summary		Rebalance scan statistics (Admin)
//	@Description	Recomputes the scan_stats counter cache from the authoritative scans table and returns the recomputed stats
//	@Tags			admin/scans
//	@Produce		json
//	@Success		200	{object}	ScanStatsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/scans/rebalance-stats [post]
func (app *application) rebalanceScanStatsHandler(w http.ResponseWriter, r *http.Request) {
	stats, err := app.store.Scans.RebalanceStats(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	admin := getUserFromContext(r.Context())
	app.requestLogger(r).Infow("scan stats rebalanced", "admin_id", admin.ID)

	if err := app.jsonResponse(w, http.StatusOK, ScanStatsResponse{Stats: stats}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateScanTypesHandler replaces all scan types with the provided array
//
//	@Summary		Update scan types (Super Admin)
//	@Description	Replaces all scan types with the provided array. Must include at least one active check_in category type and at least one active walk_in category type. Names must be unique.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			scan_types	body		UpdateScanTypesPayload	true	"Scan types to set"
//	@Success		200			{object}	ScanTypesResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/scan-types [put]
func (app *application) updateScanTypesHandler(w http.ResponseWriter, r *http.Request) {
	var req UpdateScanTypesPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// Validate unique names
	nameMap := make(map[string]bool)
	for _, st := range req.ScanTypes {
		if nameMap[st.Name] {
			app.badRequestResponse(w, r, errors.New("duplicate scan type name: "+st.Name))
			return
		}
		nameMap[st.Name] = true
	}

	// Validate at least one active check_in and one active walk_in type exist.
	hasCheckIn := false
	hasWalkIn := false
	for _, st := range req.ScanTypes {
		if st.IsActive && st.Category == store.ScanCategoryCheckIn {
			hasCheckIn = true
		}
		if st.IsActive && st.Category == store.ScanCategoryWalkIn {
			hasWalkIn = true
		}
	}
	if !hasCheckIn {
		app.badRequestResponse(w, r, errors.New("at least one active check_in scan type is required"))
		return
	}
	if !hasWalkIn {
		app.badRequestResponse(w, r, errors.New("at least one active walk_in scan type is required"))
		return
	}

	if err := app.store.Settings.UpdateScanTypes(r.Context(), req.ScanTypes); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScanTypesResponse(req)); err != nil {
		app.internalServerError(w, r, err)
	}
}
