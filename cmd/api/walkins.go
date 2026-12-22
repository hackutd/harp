package main

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/hackutd/harp/internal/store"
)

type WalkInsResponse struct {
	Pending int            `json:"pending"`
	Total   int            `json:"total"`
	Queue   []store.WalkIn `json:"queue"`
}

type PromoteWalkInsPayload struct {
	Count int `json:"count" validate:"required,min=1"`
}

type PromoteWalkInsResponse struct {
	PromotedCount int          `json:"promoted_count"`
	Promoted      []store.User `json:"promoted"`
}

type AdmitHackerPayload struct {
	Email string `json:"email" validate:"required,email"`
}

type AdmitHackerResponse struct {
	UserID           string  `json:"user_id"`
	Email            string  `json:"email"`
	AlreadyCheckedIn bool    `json:"already_checked_in"`
	MealGroup        *string `json:"meal_group"`
}

// getWalkInsHandler returns the current walk-in queue depth and pending entries
//
//	@Summary		Get walk-in queue (Super Admin)
//	@Description	Returns pending count, total count, and ordered list of un-promoted walk-in entries
//	@Tags			superadmin/walk-ins
//	@Produce		json
//	@Success		200	{object}	WalkInsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/walk-ins [get]
func (app *application) getWalkInsHandler(w http.ResponseWriter, r *http.Request) {
	pending, total, err := app.store.WalkIns.QueueDepth(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	queue, err := app.store.WalkIns.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, WalkInsResponse{
		Pending: pending,
		Total:   total,
		Queue:   queue,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// promoteWalkInsHandler promotes the next N walk-ins and sends acceptance emails, in-app notifications, and push notifications when enabled
//
//	@Summary		Promote walk-ins (Super Admin)
//	@Description	Promotes the next N un-promoted walk-ins in FIFO order and sends acceptance emails, in-app notifications, and push notifications when enabled
//	@Tags			superadmin/walk-ins
//	@Accept			json
//	@Produce		json
//	@Param			body	body		PromoteWalkInsPayload	true	"Number of walk-ins to promote"
//	@Success		200		{object}	PromoteWalkInsResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/walk-ins/promote [post]
func (app *application) promoteWalkInsHandler(w http.ResponseWriter, r *http.Request) {
	var req PromoteWalkInsPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	promoted, err := app.store.WalkIns.PromoteNext(r.Context(), req.Count, admin.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	for _, u := range promoted {
		app.backgroundJobs.Add(1)
		go func() {
			defer app.backgroundJobs.Done()
			if err := app.mailer.SendWalkInAcceptedEmail(u.Email); err != nil {
				app.logger.Errorw("failed to send walk-in accepted email", "error", err, "user_id", u.ID)
			}
		}()
		app.notifyUser(r.Context(), u.ID, "You're in! 🎉",
			"You've been admitted from the walk-in line. Head to check-in and show your QR code.", "/scan", time.Hour)
	}

	if err := app.jsonResponse(w, http.StatusOK, PromoteWalkInsResponse{
		PromotedCount: len(promoted),
		Promoted:      promoted,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// admitHackerHandler lets a hacker in by email, skipping every door gate
//
//	@Summary		Admit a hacker by email (Super Admin)
//	@Description	The door bypass: makes the account with this email an accepted hacker, released and RSVP-confirmed whatever their application said, takes them out of the walk-in queue, and records a check-in scan unless they already have one. They can then do everything a checked-in hacker can (directory, teams, hardware, prints, codes). The account must exist, so the person signs in once first, and must be a hacker. Sends no email.
//	@Tags			superadmin/walk-ins
//	@Accept			json
//	@Produce		json
//	@Param			body	body		AdmitHackerPayload	true	"Email of the account to admit"
//	@Success		200		{object}	AdmitHackerResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/admit [post]
func (app *application) admitHackerHandler(w http.ResponseWriter, r *http.Request) {
	var req AdmitHackerPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	user, err := app.store.Users.GetByEmail(r.Context(), req.Email)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound,
				fmt.Sprintf("no HARP account uses %s: have them sign in once, then try again", req.Email))
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	// Organizers and sponsors already get in by role, and a hacker row for one
	// would put them in hacker-only lists.
	if user.Role != store.RoleHacker {
		what := "an organizer"
		if user.Role == store.RoleSponsor {
			what = "a sponsor"
		}
		app.badRequestResponse(w, r, fmt.Errorf("%s is %s, not a hacker", user.Email, what))
		return
	}

	scanTypes, err := app.store.Settings.GetScanTypes(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	checkInTypes, checkIn := checkInScanTypes(scanTypes)
	if checkIn == nil {
		app.badRequestResponse(w, r, errors.New("no check-in scan type is turned on: add one under scan types"))
		return
	}

	if err := app.store.Application.Admit(r.Context(), user.ID, admin.ID); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	checkedIn, err := app.store.Scans.HasCheckIn(r.Context(), user.ID, checkInTypes)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if !checkedIn {
		scan := &store.Scan{UserID: user.ID, ScanType: checkIn.Name, ScannedBy: &admin.ID, Points: checkIn.Points}
		// A conflict is a check-in scan landing at the same moment: they're in either way.
		if err := app.store.Scans.Create(r.Context(), scan); err != nil && !errors.Is(err, store.ErrConflict) {
			app.internalServerError(w, r, err)
			return
		}
	}

	var mealGroup *string
	hackerApp, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	switch {
	case err == nil:
		mealGroup = app.assignMealGroup(r.Context(), hackerApp)
	case !errors.Is(err, store.ErrNotFound):
		app.requestLogger(r).Warnw("failed to fetch application for meal group assignment", "user_id", user.ID, "error", err)
	}

	app.requestLogger(r).Infow("hacker admitted by super admin",
		"actor_id", admin.ID,
		"user_id", user.ID,
		"already_checked_in", checkedIn,
	)

	if err := app.jsonResponse(w, http.StatusOK, AdmitHackerResponse{
		UserID:           user.ID,
		Email:            user.Email,
		AlreadyCheckedIn: checkedIn,
		MealGroup:        mealGroup,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}
