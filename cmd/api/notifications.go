package main

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"time"

	"github.com/hackutd/harp/internal/store"
)

type VapidPublicKeyResponse struct {
	PublicKey string `json:"public_key"`
}

type SubscribePushPayload struct {
	Endpoint  string `json:"endpoint" validate:"required,url"`
	P256dh    string `json:"p256dh" validate:"required"`
	Auth      string `json:"auth" validate:"required"`
	UserAgent string `json:"user_agent"`
}

type UnsubscribePushPayload struct {
	Endpoint string `json:"endpoint" validate:"required"`
}

type NotificationFeedResponse struct {
	Notifications []store.ScheduledNotification `json:"notifications"`
	// SeenAt is when the user last opened their notifications (null if never).
	SeenAt *time.Time `json:"seen_at"`
}

const notificationFeedLimit = 50

// getNotificationFeedHandler returns sent notifications visible to the current user.
//
//	@Summary		Get notification feed
//	@Description	Returns sent notifications targeted at the current user's role (or all roles), newest first. Notifications for a meal group are only included for hackers in that group.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	NotificationFeedResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/notifications/feed [get]
func (app *application) getNotificationFeedHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	// Only hackers have a meal group; everyone else sees no group-targeted ones.
	var mealGroup *string
	if user.Role == store.RoleHacker {
		group, err := app.store.Application.GetMealGroupByUserID(r.Context(), user.ID)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			app.internalServerError(w, r, err)
			return
		}
		mealGroup = group
	}

	notifications, err := app.store.ScheduledNotifications.ListSentForUser(r.Context(), user.Role, mealGroup, notificationFeedLimit)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	personal, err := app.store.UserNotifications.ListForUser(r.Context(), user.ID, notificationFeedLimit)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	notifications = mergeNotificationFeed(notifications, personal, notificationFeedLimit)

	if err := app.jsonResponse(w, http.StatusOK, NotificationFeedResponse{Notifications: notifications, SeenAt: user.NotificationsSeenAt}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// markNotificationsSeenHandler records that the current user has viewed their notifications.
//
//	@Summary		Mark notifications seen
//	@Description	Marks every notification sent so far as seen for the current user
//	@Tags			hackers
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/notifications/seen [post]
func (app *application) markNotificationsSeenHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if err := app.store.Users.MarkNotificationsSeen(r.Context(), user.ID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// getVapidPublicKeyHandler returns the VAPID public key for push subscription.
//
//	@Summary		Get VAPID public key
//	@Description	Returns the server's VAPID public key for push notification subscription
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	VapidPublicKeyResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		503	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/notifications/vapid-public-key [get]
func (app *application) getVapidPublicKeyHandler(w http.ResponseWriter, r *http.Request) {
	if app.config.vapid.publicKey == "" {
		writeJSONError(w, http.StatusServiceUnavailable, "push notifications not configured")
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, VapidPublicKeyResponse{PublicKey: app.config.vapid.publicKey}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// subscribePushHandler registers a push subscription for the current user.
//
//	@Summary		Subscribe to push notifications
//	@Description	Stores a Web Push subscription for the authenticated user
//	@Tags			hackers
//	@Accept			json
//	@Produce		json
//	@Param			subscription	body	SubscribePushPayload	true	"Push subscription"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		503	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/notifications/subscribe [post]
func (app *application) subscribePushHandler(w http.ResponseWriter, r *http.Request) {
	if app.config.vapid.publicKey == "" {
		writeJSONError(w, http.StatusServiceUnavailable, "push notifications not configured")
		return
	}

	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var payload SubscribePushPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := validatePushEndpoint(payload.Endpoint, app.config.vapid.allowedEndpointHosts); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	sub := &store.PushSubscription{
		UserID:    user.ID,
		Endpoint:  payload.Endpoint,
		P256dh:    payload.P256dh,
		Auth:      payload.Auth,
		UserAgent: payload.UserAgent,
	}

	if err := app.store.PushSubscriptions.Upsert(r.Context(), sub); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// unsubscribePushHandler removes a push subscription owned by the current user.
//
//	@Summary		Unsubscribe from push notifications
//	@Description	Removes the given Web Push subscription for the authenticated user
//	@Tags			hackers
//	@Accept			json
//	@Param			subscription	body	UnsubscribePushPayload	true	"Subscription to remove"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/notifications/subscribe [delete]
func (app *application) unsubscribePushHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var payload UnsubscribePushPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := app.store.PushSubscriptions.DeleteByEndpoint(r.Context(), user.ID, payload.Endpoint); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("subscription not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// mergeNotificationFeed folds a user's own notifications into the role-wide
// feed, newest first, keeping at most limit.
func mergeNotificationFeed(feed []store.ScheduledNotification, personal []store.UserNotification, limit int) []store.ScheduledNotification {
	for _, n := range personal {
		sentAt := n.CreatedAt
		feed = append(feed, store.ScheduledNotification{
			ID:          n.ID,
			Title:       n.Title,
			Body:        n.Body,
			URL:         n.URL,
			ScheduledAt: n.CreatedAt,
			SentAt:      &sentAt,
			CreatedAt:   n.CreatedAt,
			UpdatedAt:   n.CreatedAt,
		})
	}
	sort.SliceStable(feed, func(i, j int) bool { return feed[i].SentAt.After(*feed[j].SentAt) })
	if len(feed) > limit {
		feed = feed[:limit]
	}
	return feed
}

// userPushTimeout bounds one background push to a single user's devices.
const userPushTimeout = 30 * time.Second

// notifyUser puts a notification in one user's feed and pushes it to their
// devices. Both are best effort: whatever prompted it already happened. ttl is
// how long a push service may hold the message for an offline device.
func (app *application) notifyUser(ctx context.Context, userID, title, body, url string, ttl time.Duration) {
	n := &store.UserNotification{UserID: userID, Title: title, Body: body, URL: &url}
	if err := app.store.UserNotifications.Create(ctx, n); err != nil {
		app.logger.Warnw("failed to record user notification", "user_id", userID, "error", err)
		return
	}
	if !app.pushConfigured() {
		return
	}
	subs, err := app.store.PushSubscriptions.ListByUserIDs(ctx, []string{userID})
	if err != nil || len(subs) == 0 {
		if err != nil {
			app.logger.Warnw("failed to load push subscriptions", "user_id", userID, "error", err)
		}
		return
	}

	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		ctx, cancel := context.WithTimeout(context.Background(), userPushTimeout)
		defer cancel()
		payload := pushPayload{ID: "user-" + n.ID, Title: title, Body: body, URL: &url}
		if _, err := app.sendPushToSubscriptions(ctx, subs, payload, app.webpushOptions(ttl)); err != nil {
			app.logger.Warnw("user push failed", "user_id", userID, "error", err)
		}
	}()
}
