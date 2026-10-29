package main

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/store"
	"github.com/supertokens/supertokens-golang/supertokens"
)

// A user owns at most one resume and five travel receipts, so the cleanup is a
// handful of deletes; this only has to outlast a slow bucket.
const userUploadDeleteTimeout = 2 * time.Minute

// deleteUserAndIdentity permanently removes a user's rows, their uploaded
// objects, and their auth identity. Shared by the self-serve and super admin
// delete handlers so the two can never drift.
//
// Storage and SuperTokens cleanup are best-effort: the database rows are already
// gone by then, so a failure there is logged rather than surfaced. Returns
// store.ErrNotFound when no such user exists.
func (app *application) deleteUserAndIdentity(r *http.Request, user *store.User) error {
	paths, err := app.store.Users.Delete(r.Context(), user.ID)
	if err != nil {
		return err
	}

	if paths != nil && (len(paths.Resumes) > 0 || len(paths.TravelReceipts) > 0 || len(paths.Photos) > 0) {
		go app.deleteUserUploads(user.ID, paths)
	}

	if err := supertokens.DeleteUser(user.SuperTokensUserID); err != nil {
		app.requestLogger(r).Errorw("failed to delete supertokens user", "user_id", user.ID, "error", err)
	}

	return nil
}

// deleteUserUploads removes the objects a user deletion orphaned. It runs on its
// own context so the work outlives the request that triggered it.
func (app *application) deleteUserUploads(userID string, paths *store.DeletedUserPaths) {
	objectPaths := append(append(append([]string{}, paths.Resumes...), paths.TravelReceipts...), paths.Photos...)
	for _, photo := range paths.Photos {
		objectPaths = append(objectPaths, photoThumbPath(photo))
	}

	if app.gcsClient == nil {
		app.logger.Warnw("skipping upload cleanup because gcs is not configured",
			"user_id", userID, "objects", len(objectPaths),
		)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), userUploadDeleteTimeout)
	defer cancel()

	for _, objectPath := range objectPaths {
		// A photo only has a thumbnail once someone viewed it in the directory.
		if err := app.gcsClient.DeleteObject(ctx, objectPath); err != nil && !errors.Is(err, gcs.ErrObjectNotExist) {
			app.logger.Warnw("failed to delete uploaded file from object storage",
				"user_id", userID, "path", objectPath, "error", err,
			)
		}
	}
}

// deleteMyAccountHandler permanently deletes the current user's account.
//
//	@Summary		Delete my account
//	@Description	Permanently deletes the authenticated user's account, application, uploads, scans, and auth identity
//	@Tags			hackers
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/users/me [delete]
func (app *application) deleteMyAccountHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if err := app.deleteUserAndIdentity(r, user); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("user not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

type UpdateThemePayload struct {
	Theme store.Theme `json:"theme" validate:"required,oneof=light dark"`
}

// updateMyThemeHandler stores the caller's portal colour scheme.
//
//	@Summary		Set my theme
//	@Description	Sets the authenticated user's portal colour scheme (light or dark). Applies to the hacker and admin portals.
//	@Tags			users
//	@Accept			json
//	@Produce		json
//	@Param			theme	body		UpdateThemePayload	true	"Theme"
//	@Success		200		{object}	UserResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/users/me/theme [patch]
func (app *application) updateMyThemeHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req UpdateThemePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := app.store.Users.UpdateTheme(r.Context(), user.ID, req.Theme); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("user not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	updated := *user
	updated.Theme = req.Theme
	if err := app.jsonResponse(w, http.StatusOK, app.newUserResponse(&updated)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// switchToSponsorHandler moves a hacker whose email has active sponsor access
// onto the sponsor role. Accounts created before the access was granted keep
// the hacker role, so this is how they take the offer /auth/me makes.
//
//	@Summary		Switch to the sponsor portal
//	@Description	Changes the authenticated hacker's role to sponsor. Only allowed while their email has active sponsor access; admins and sponsors cannot use it. The hacker side, including their application, is no longer reachable afterwards; a super admin can switch them back.
//	@Tags			users
//	@Produce		json
//	@Success		200	{object}	UserResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/users/me/sponsor-role [post]
func (app *application) switchToSponsorHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if user.Role != store.RoleHacker {
		app.forbiddenResponse(w, r, errors.New("only hackers can switch to the sponsor portal"))
		return
	}

	if _, err := app.store.SponsorAccess.FindActive(r.Context(), user.Email); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.forbiddenResponse(w, r, errors.New("this email has no active sponsor access"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	updated, err := app.store.Users.UpdateRole(r.Context(), user.ID, store.RoleSponsor)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("user not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	app.requestLogger(r).Infow("hacker switched to sponsor role", "user_id", user.ID)

	if err := app.jsonResponse(w, http.StatusOK, app.newUserResponse(updated)); err != nil {
		app.internalServerError(w, r, err)
	}
}
