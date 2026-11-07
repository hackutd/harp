package main

import (
	"context"
	"encoding/json"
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
	// QueuePosition is their spot in the walk-in queue; set only when a
	// walk-in scan adds them.
	QueuePosition *int `json:"queue_position,omitempty"`
}

type ScannedPerson struct {
	Name     string  `json:"name"`
	PhotoURL *string `json:"photo_url,omitempty"`
	// Under18 flags an age under 18 on their application. It's the age they
	// gave when applying, so staff check ID.
	Under18 bool `json:"under_18,omitempty"`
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
//	@Description	Records a scan for a user. key must be the signature from the scanned person code's k parameter, or the scan is refused before anything is looked up. Validates scan type exists and is active. Only hackers can be scanned: a sponsor's or organizer's code is refused for every type. Check-in scans require the user to be accepted and, unless the check_in_requires_rsvp setting is off, to have confirmed their RSVP; hackers promoted from the walk-in queue are exempt from every RSVP check. Walk-in scans refuse anyone already checked in, waiting in the queue or able to check in, and queue everyone else (including accepted hackers whose RSVP keeps them out), returning the queue position. Other scans require the user to have checked in and still be accepted. Shop scans deduct the type's points from the user's balance and are repeatable. Every refusal names the person, and a successful scan returns their name and photo, and under_18 when their application gives an age under 18.
//	@Tags			admin/scans
//	@Accept			json
//	@Produce		json
//	@Param			scan	body		CreateScanPayload	true	"Scan to create"
//	@Success		201		{object}	CreateScanResponse
//	@Failure		400		{object}	object{error=string}	"Invalid body or scan type, or a QR code HARP didn't sign"
//	@Failure		401		{object}	object{error=string}
//	@Failure		402		{object}	object{error=string}	"Insufficient points for shop scan"
//	@Failure		403		{object}	object{error=string}	"Not a hacker, not accepted, RSVP not confirmed, or not yet checked in"
//	@Failure		404		{object}	object{error=string}	"The account no longer exists"
//	@Failure		409		{object}	object{error=string}	"Already scanned for this type, or a walk-in already checked in, queued or able to check in"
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
		app.badRequestResponse(w, r, errors.New("this scan type no longer exists: pick another"))
		return
	}

	if !found.IsActive {
		app.badRequestResponse(w, r, fmt.Errorf("%s was turned off: pick another scan type", found.DisplayName))
		return
	}

	scannedUser, err := app.store.Users.GetByID(r.Context(), req.UserID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("user not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	hackerApp, err := app.store.Application.GetByUserID(r.Context(), req.UserID)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		app.internalServerError(w, r, err)
		return
	}
	// Every refusal names who was scanned, so staff can tell a wrong person
	// from a wrong code. Their photo waits for a recorded scan: on a cache miss
	// it costs a trip to storage that a refusal never shows.
	name := scannedName(scannedUser, hackerApp)

	// Sponsors and organizers carry a code only to connect; they never check
	// in, eat or spend points.
	if scannedUser.Role != store.RoleHacker {
		what := "an organizer"
		if scannedUser.Role == store.RoleSponsor {
			what = "a sponsor"
		}
		app.forbiddenMessageResponse(w, r, fmt.Errorf("%s is %s, not a hacker", name, what))
		return
	}

	var checkInTypes []string
	for _, st := range scanTypes {
		if st.Category == store.ScanCategoryCheckIn {
			checkInTypes = append(checkInTypes, st.Name)
		}
	}

	var queuePosition *int

	// Walk-in scan: skip check-in prerequisite, enqueue user, send queued email.
	if found.Category == store.ScanCategoryWalkIn {
		// The queue is only for people who aren't in yet.
		checkedIn, err := app.store.Scans.HasCheckIn(r.Context(), req.UserID, checkInTypes)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if checkedIn {
			app.conflictResponse(w, r, fmt.Errorf("%s is already checked in", name))
			return
		}
		queued, _, err := app.store.WalkIns.Position(r.Context(), req.UserID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if queued > 0 {
			app.conflictResponse(w, r, fmt.Errorf("%s is already in the walk-in queue (#%d)", name, queued))
			return
		}
		// The queue takes exactly the people check-in refuses, so the two
		// scanners never send someone back and forth.
		refusal, err := app.checkInRefusal(r.Context(), req.UserID, name)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if refusal == nil {
			app.conflictResponse(w, r, fmt.Errorf("%s has a spot: scan them at check-in", name))
			return
		}

		inserted, position, err := app.store.WalkIns.Enqueue(r.Context(), req.UserID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if inserted {
			queuePosition = &position
			go func() {
				if err := app.mailer.SendWalkInQueuedEmail(scannedUser.Email, position); err != nil {
					app.requestLogger(r).Errorw("failed to send walk-in queued email", "error", err)
				}
			}()
		}
	} else if found.Category != store.ScanCategoryCheckIn {
		// Non-walk-in, non-check-in scans require the user to have checked in first.
		hasCheckIn, err := app.store.Scans.HasCheckIn(r.Context(), req.UserID, checkInTypes)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if !hasCheckIn {
			app.forbiddenMessageResponse(w, r, fmt.Errorf("%s hasn't checked in yet: send them to check-in", name))
			return
		}

		// A super admin can change someone's status after they check in, which
		// ends their meals, swag and shop scans.
		if hackerApp != nil && hackerApp.Status != store.StatusAccepted {
			app.forbiddenMessageResponse(w, r, fmt.Errorf("%s is no longer accepted", name))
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
			app.conflictResponse(w, r, fmt.Errorf("%s is already checked in", name))
			return
		}

		refusal, err := app.checkInRefusal(r.Context(), req.UserID, name)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if refusal != nil {
			app.forbiddenMessageResponse(w, r, refusal)
			return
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
				pointsName, err := app.store.Settings.GetPointsName(r.Context())
				if err != nil {
					pointsName = "points"
				}
				writeJSONError(w, http.StatusPaymentRequired,
					fmt.Sprintf("%s has %d %s: %s costs %d", name, newBalance, pointsName, found.DisplayName, found.Points))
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
			app.conflictResponse(w, r, fmt.Errorf("%s was already scanned for %s", name, found.DisplayName))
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
		mealGroup = app.assignMealGroup(r.Context(), hackerApp)
	} else if hackerApp != nil {
		mealGroup = hackerApp.MealGroup
	}

	response := CreateScanResponse{
		Scan:      scan,
		MealGroup: mealGroup,
		Balance:   balance,
		Person: &ScannedPerson{
			Name:     name,
			PhotoURL: app.photoThumbURL(r.Context(), scannedUser.PhotoPath, scannedUser.ProfilePictureURL),
			Under18:  under18(hackerApp),
		},
		QueuePosition: queuePosition,
	}

	if err := app.jsonResponse(w, http.StatusCreated, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// scannedName names who was scanned, from their application (their email
// when they never applied, like most walk-ins).
func scannedName(user *store.User, application *store.Application) string {
	if application != nil {
		if name := hackerName(application); name != "" {
			return name
		}
	}
	return user.Email
}

// under18 reports an age under 18 on the application. No birth date is kept,
// so a birthday since they applied isn't seen.
func under18(application *store.Application) bool {
	if application == nil {
		return false
	}
	var responses struct {
		Age *float64 `json:"age"`
	}
	// An age that isn't a number (an unsubmitted draft) reads as no age; the
	// decoder would otherwise leave a zero behind it.
	if json.Unmarshal(application.Responses, &responses) != nil || responses.Age == nil {
		return false
	}
	return *responses.Age < 18
}

// checkInRefusal says why a hacker who hasn't checked in can't check in now,
// or nil when they can. The walk-in scan queues exactly the people it refuses.
func (app *application) checkInRefusal(ctx context.Context, userID, name string) (refusal, err error) {
	eligibility, err := app.store.Application.GetCheckInEligibility(ctx, userID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return fmt.Errorf("%s never applied: scan them as a walk-in to join the queue", name), nil
		}
		return nil, err
	}

	if eligibility.Status != store.StatusAccepted {
		var queued int
		if eligibility.Status == store.StatusWaitlisted {
			if queued, _, err = app.store.WalkIns.Position(ctx, userID); err != nil {
				return nil, err
			}
		}
		return notAcceptedError(name, eligibility.Status, queued), nil
	}

	// Being let in from the walk-in queue is a fresh claim on a spot, whatever
	// their RSVP said before they queued, and they never answer the RSVP form.
	if eligibility.PromotedWalkIn {
		return nil, nil
	}

	// A spot given up, by the hacker or a super admin, went to someone else,
	// so it blocks check-in even when check-in doesn't require an RSVP.
	switch eligibility.RSVPStatus {
	case store.RSVPWithdrawn:
		return fmt.Errorf("%s withdrew their RSVP", name), nil
	case store.RSVPForfeited:
		return fmt.Errorf("%s's RSVP expired", name), nil
	case store.RSVPConfirmed:
		return nil, nil
	}

	requiresRSVP, err := app.store.Settings.GetCheckInRequiresRSVP(ctx)
	if err != nil {
		return nil, err
	}
	switch {
	case !requiresRSVP:
		return nil, nil
	case eligibility.RSVPStatus == store.RSVPDeclined:
		return fmt.Errorf("%s declined their spot", name), nil
	default:
		return fmt.Errorf("%s hasn't confirmed their RSVP", name), nil
	}
}

// notAcceptedError says why someone who isn't accepted can't check in;
// queued is their walk-in queue spot, 0 when they aren't waiting in it.
func notAcceptedError(name string, status store.ApplicationStatus, queued int) error {
	switch {
	case queued > 0:
		return fmt.Errorf("%s is #%d in the walk-in queue and hasn't been let in yet", name, queued)
	case status == store.StatusDraft:
		return fmt.Errorf("%s never submitted their application", name)
	case status == store.StatusSubmitted:
		return fmt.Errorf("%s's application is still under review", name)
	case status == store.StatusRejected:
		return fmt.Errorf("%s wasn't accepted", name)
	default:
		return fmt.Errorf("%s is %s, not accepted", name, status)
	}
}

// assignMealGroup gives a checked-in hacker a random meal group unless they
// have one. Without an application there's nothing to hold it.
func (app *application) assignMealGroup(ctx context.Context, hackerApp *store.Application) *string {
	if hackerApp == nil {
		return nil
	}
	if hackerApp.MealGroup != nil {
		return hackerApp.MealGroup // Already assigned
	}

	groups, err := app.store.Settings.GetMealGroups(ctx)
	if err != nil {
		app.loggerFromContext(ctx).Warnw("failed to fetch meal groups for assignment", "error", err)
		return nil
	}

	if len(groups) == 0 {
		return nil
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
