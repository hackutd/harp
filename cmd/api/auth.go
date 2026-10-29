package main

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/hackutd/harp/internal/store"
)

type UserResponse struct {
	ID    string         `json:"id"`
	Email string         `json:"email"`
	Role  store.UserRole `json:"role"`
	// ProfilePictureUrl is the picture to show: the uploaded photo if there is
	// one, otherwise the Google picture.
	ProfilePictureUrl *string          `json:"profilePictureUrl,omitempty"`
	CustomPhoto       bool             `json:"customPhoto"`
	GooglePictureUrl  *string          `json:"googlePictureUrl,omitempty"`
	AuthMethod        store.AuthMethod `json:"authMethod"`
	Theme             store.Theme      `json:"theme"`
	// SponsorAccess is set for a hacker whose email has been granted sponsor
	// access since their account was made, so the portal can offer them the
	// sponsor side. Nil for everyone else, including admins, who are never
	// moved out of their role by a grant.
	SponsorAccess *SponsorAccessOffer `json:"sponsorAccess,omitempty"`
	// ScanKey is the k parameter of the user's QR code, which staff scanners
	// require. Every user response carries it, since the portal replaces its
	// user with whichever one came back last.
	ScanKey   string    `json:"scanKey"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// SponsorAccessOffer is the sponsor access a hacker could switch to.
type SponsorAccessOffer struct {
	ID          string    `json:"id"`
	SponsorName string    `json:"sponsorName"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

// getCurrentUserHandler returns the authenticated user's profile
//
//	@Summary		Get current user
//	@Description	Returns the authenticated user's profile. For a hacker whose email has active sponsor access, sponsorAccess describes the sponsor portal they can switch to.
//	@Tags			auth
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	UserResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Router			/auth/me [get]
func (app *application) getCurrentUserHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
		return
	}

	resp := app.newUserResponse(user)
	if user.Role == store.RoleHacker {
		access, err := app.store.SponsorAccess.FindActive(r.Context(), user.Email)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			app.internalServerError(w, r, err)
			return
		}
		if access != nil {
			resp.SponsorAccess = &SponsorAccessOffer{ID: access.ID, SponsorName: access.SponsorName, ExpiresAt: access.ExpiresAt}
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// JSON response for email auth method check
type CheckEmailResponse struct {
	Exists     bool              `json:"exists"`
	AuthMethod *store.AuthMethod `json:"auth_method,omitempty"`
}

// checkEmailAuthMethodHandler checks if an email is registered and returns the auth method
//
//	@Summary		Check email auth method
//	@Description	Checks if an email is registered and returns the auth method used
//	@Tags			auth
//	@Accept			json
//	@Produce		json
//	@Param			email	query		string	true	"Email address to check"
//	@Success		200		{object}	CheckEmailResponse
//	@Failure		400		{object}	object{error=string}
//	@Router			/auth/check-email [get]
func (app *application) checkEmailAuthMethodHandler(w http.ResponseWriter, r *http.Request) {
	email := r.URL.Query().Get("email")
	if email == "" {
		app.badRequestResponse(w, r, fmt.Errorf("email query parameter is required"))
		return
	}

	user, err := app.store.Users.GetByEmail(r.Context(), email)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			// Email not registered
			if err := app.jsonResponse(w, http.StatusOK, CheckEmailResponse{Exists: false}); err != nil {
				app.internalServerError(w, r, err)
			}
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	// Email exists - return the auth method
	if err := app.jsonResponse(w, http.StatusOK, CheckEmailResponse{
		Exists:     true,
		AuthMethod: &user.AuthMethod,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}
