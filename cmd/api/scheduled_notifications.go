package main

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

type ScheduledNotificationPayload struct {
	Title      string  `json:"title" validate:"required,min=1,max=100"`
	Body       string  `json:"body" validate:"required,min=1,max=300"`
	URL        *string `json:"url"`
	TargetRole *string `json:"target_role" validate:"omitempty,oneof=hacker admin super_admin"`
	// TargetMealGroup sends only to hackers in this meal group. It must name a
	// configured group, and target_role must then be empty or hacker.
	TargetMealGroup *string   `json:"target_meal_group" validate:"omitempty,max=50"`
	ScheduledAt     time.Time `json:"scheduled_at" validate:"required"`
}

const scheduledNotificationMinLead = time.Minute

// GenerateScheduleNotificationsPayload configures reminder generation from the schedule.
type GenerateScheduleNotificationsPayload struct {
	// LeadMinutes is how many minutes before each event the reminder should fire.
	LeadMinutes int     `json:"lead_minutes" validate:"required,min=1,max=1440"`
	TargetRole  *string `json:"target_role" validate:"omitempty,oneof=hacker admin super_admin"`
}

// DelayScheduledNotificationsPayload pushes several notifications back at once.
type DelayScheduledNotificationsPayload struct {
	IDs     []string `json:"ids" validate:"required,min=1,max=500,dive,uuid"`
	Minutes int      `json:"minutes" validate:"required,min=1,max=1440"`
}

// DelayScheduledNotificationsResult says how many moved; skipped ones were sent,
// failed, mid-delivery or gone by the time the request landed.
type DelayScheduledNotificationsResult struct {
	Delayed int `json:"delayed"`
	Skipped int `json:"skipped"`
}

type ScheduledNotificationListResponse struct {
	Notifications []store.ScheduledNotification `json:"notifications"`
}

// listScheduledNotificationsHandler returns all scheduled notifications.
//
//	@Summary		List scheduled notifications (Super Admin)
//	@Description	Returns all scheduled notifications ordered by scheduled time descending
//	@Tags			superadmin/notifications
//	@Produce		json
//	@Success		200	{object}	ScheduledNotificationListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications [get]
func (app *application) listScheduledNotificationsHandler(w http.ResponseWriter, r *http.Request) {
	notifications, err := app.store.ScheduledNotifications.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScheduledNotificationListResponse{Notifications: notifications}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createScheduledNotificationHandler schedules a new notification.
//
//	@Summary		Create scheduled notification (Super Admin)
//	@Description	Schedules a push notification for delivery at the specified time. With target_meal_group it goes only to hackers in that meal group; the group must exist and target_role must be empty or hacker.
//	@Tags			superadmin/notifications
//	@Accept			json
//	@Produce		json
//	@Param			notification	body		ScheduledNotificationPayload	true	"Notification to schedule"
//	@Success		201				{object}	store.ScheduledNotification
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications [post]
func (app *application) createScheduledNotificationHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var payload ScheduledNotificationPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := prepareScheduledNotificationPayload(&payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if !app.checkMealGroupTarget(w, r, payload.TargetMealGroup) {
		return
	}

	n := &store.ScheduledNotification{
		Title:           payload.Title,
		Body:            payload.Body,
		URL:             payload.URL,
		TargetRole:      toUserRolePtr(payload.TargetRole),
		TargetMealGroup: payload.TargetMealGroup,
		ScheduledAt:     payload.ScheduledAt,
		CreatedBy:       &user.ID,
	}

	if err := app.store.ScheduledNotifications.Create(r.Context(), n); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, n); err != nil {
		app.internalServerError(w, r, err)
	}
}

// generateScheduleNotificationsHandler builds reminder notifications from the schedule.
//
//	@Summary		Generate notifications from schedule (Super Admin)
//	@Description	Creates a reminder notification for each schedule event, scheduled the configured number of minutes before the event start time. Re-running replaces any pending schedule-generated reminders so the latest schedule and lead time are used; sent, failed and currently-delivering reminders are left alone, and reminders whose send time has already passed are skipped.
//	@Tags			superadmin/notifications
//	@Accept			json
//	@Produce		json
//	@Param			config	body		GenerateScheduleNotificationsPayload	true	"Reminder generation config"
//	@Success		201		{object}	store.ScheduleNotificationGenerationResult
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications/from-schedule [post]
func (app *application) generateScheduleNotificationsHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var payload GenerateScheduleNotificationsPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	lead := time.Duration(payload.LeadMinutes) * time.Minute

	result, err := app.store.ScheduledNotifications.GenerateFromSchedule(
		r.Context(), lead, toUserRolePtr(payload.TargetRole), user.ID, time.Now(),
	)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, result); err != nil {
		app.internalServerError(w, r, err)
	}
}

// delayScheduledNotificationsHandler pushes pending notifications back.
//
//	@Summary		Delay scheduled notifications (Super Admin)
//	@Description	Pushes each listed notification back by the given minutes, for when events run late. Manual and schedule-generated reminders alike; only pending ones move, and the rest count as skipped. Regenerating reminders from the schedule rebuilds schedule-generated ones from the event times, so move the events too if they are late.
//	@Tags			superadmin/notifications
//	@Accept			json
//	@Produce		json
//	@Param			delay	body		DelayScheduledNotificationsPayload	true	"Notifications and minutes to delay"
//	@Success		200		{object}	DelayScheduledNotificationsResult
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications/delay [post]
func (app *application) delayScheduledNotificationsHandler(w http.ResponseWriter, r *http.Request) {
	var payload DelayScheduledNotificationsPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// Duplicates would inflate the skipped count.
	slices.Sort(payload.IDs)
	payload.IDs = slices.Compact(payload.IDs)

	delayed, err := app.store.ScheduledNotifications.Delay(r.Context(), payload.IDs, time.Duration(payload.Minutes)*time.Minute)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	result := DelayScheduledNotificationsResult{Delayed: delayed, Skipped: len(payload.IDs) - delayed}
	if err := app.jsonResponse(w, http.StatusOK, result); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateScheduledNotificationHandler updates a pending scheduled notification.
//
//	@Summary		Update scheduled notification (Super Admin)
//	@Description	Updates a pending notification. Returns 409 if already sent or currently being delivered.
//	@Tags			superadmin/notifications
//	@Accept			json
//	@Produce		json
//	@Param			notificationID	path		string							true	"Notification ID"
//	@Param			notification	body		ScheduledNotificationPayload	true	"Notification updates"
//	@Success		200				{object}	store.ScheduledNotification
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		409				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications/{notificationID} [patch]
func (app *application) updateScheduledNotificationHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "notificationID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing notification ID"))
		return
	}

	var payload ScheduledNotificationPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := prepareScheduledNotificationPayload(&payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if !app.checkMealGroupTarget(w, r, payload.TargetMealGroup) {
		return
	}

	n := &store.ScheduledNotification{
		ID:              id,
		Title:           payload.Title,
		Body:            payload.Body,
		URL:             payload.URL,
		TargetRole:      toUserRolePtr(payload.TargetRole),
		TargetMealGroup: payload.TargetMealGroup,
		ScheduledAt:     payload.ScheduledAt,
	}

	if err := app.store.ScheduledNotifications.Update(r.Context(), n); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			app.notFoundResponse(w, r, errors.New("notification not found"))
			return
		case errors.Is(err, store.ErrNotificationInFlight):
			app.conflictResponse(w, r, errors.New("notification is being delivered right now, try again in a moment"))
			return
		case errors.Is(err, store.ErrConflict):
			app.conflictResponse(w, r, errors.New("notification already sent"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, n); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteScheduledNotificationHandler deletes a scheduled notification.
//
//	@Summary		Delete scheduled notification (Super Admin)
//	@Description	Deletes a notification, whether pending or already sent.
//	@Tags			superadmin/notifications
//	@Param			notificationID	path	string	true	"Notification ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/notifications/{notificationID} [delete]
func (app *application) deleteScheduledNotificationHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "notificationID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing notification ID"))
		return
	}

	if err := app.store.ScheduledNotifications.Delete(r.Context(), id); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			app.notFoundResponse(w, r, errors.New("notification not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func toUserRolePtr(s *string) *store.UserRole {
	if s == nil || *s == "" {
		return nil
	}
	r := store.UserRole(*s)
	return &r
}

func prepareScheduledNotificationPayload(payload *ScheduledNotificationPayload) error {
	payload.Title = strings.TrimSpace(payload.Title)
	payload.Body = strings.TrimSpace(payload.Body)

	normalizedURL, err := normalizeScheduledNotificationURL(payload.URL)
	if err != nil {
		return err
	}
	payload.URL = normalizedURL

	if payload.TargetMealGroup != nil {
		group := strings.TrimSpace(*payload.TargetMealGroup)
		if group == "" {
			payload.TargetMealGroup = nil
		} else {
			payload.TargetMealGroup = &group
		}
	}

	if err := Validate.Struct(*payload); err != nil {
		return err
	}

	// Meal groups only exist for hackers, so a group target is a hacker target.
	if payload.TargetMealGroup != nil {
		if payload.TargetRole != nil && *payload.TargetRole != "" && *payload.TargetRole != string(store.RoleHacker) {
			return errors.New("target_meal_group can only be combined with target_role hacker")
		}
		hacker := string(store.RoleHacker)
		payload.TargetRole = &hacker
	}

	if payload.ScheduledAt.Before(time.Now().Add(scheduledNotificationMinLead)) {
		return errors.New("scheduled_at must be at least 1 minute in the future")
	}

	return nil
}

// checkMealGroupTarget writes a 400 and returns false when group is set but is
// not one of the configured meal groups. A nil group always passes.
func (app *application) checkMealGroupTarget(w http.ResponseWriter, r *http.Request, group *string) bool {
	if group == nil {
		return true
	}

	groups, err := app.store.Settings.GetMealGroups(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return false
	}

	if !slices.Contains(groups, *group) {
		app.badRequestResponse(w, r, errors.New("unknown meal group: "+*group))
		return false
	}

	return true
}

func normalizeScheduledNotificationURL(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}

	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, nil
	}

	if strings.Contains(trimmed, "\\") ||
		strings.HasPrefix(trimmed, "//") {
		return nil, errors.New("url must be a same-origin path")
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, errors.New("url must be a valid same-origin path")
	}

	if parsed.IsAbs() || parsed.Host != "" || parsed.Path == "" || !strings.HasPrefix(parsed.Path, "/") {
		return nil, errors.New("url must be a same-origin path")
	}

	normalized := parsed.String()
	return &normalized, nil
}
