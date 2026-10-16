package main

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// A sponsor's booth QR opens their booth page, where a hacker can share their
// profile with that sponsor. A share counts as consent for that sponsor alone.

type DirectoryBoothResponse struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Tier        string `json:"tier"`
	Description string `json:"description"`
	WebsiteURL  string `json:"website_url"`
	// Shared: the caller shared their profile here. Always false for anyone
	// but a hacker, who are the only ones with an application to share.
	Shared bool `json:"shared"`
}

// writeDirectoryBooth loads the sponsor in the URL and writes its booth page,
// or a 404 for an unknown sponsor.
func (app *application) writeDirectoryBooth(w http.ResponseWriter, r *http.Request, user *store.User) {
	sponsorID := chi.URLParam(r, "sponsorID")
	if Validate.Var(sponsorID, "uuid") != nil {
		app.notFoundResponse(w, r, store.ErrNotFound)
		return
	}
	sponsor, err := app.store.Sponsors.GetByID(r.Context(), sponsorID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	resp := DirectoryBoothResponse{
		ID:          sponsor.ID,
		Name:        sponsor.Name,
		Tier:        sponsor.Tier,
		Description: sponsor.Description,
		WebsiteURL:  sponsor.WebsiteURL,
	}
	if user.Role == store.RoleHacker {
		if resp.Shared, err = app.store.Sponsors.HasSharedBooth(r.Context(), sponsor.ID, user.ID); err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getDirectoryBoothHandler returns a sponsor's booth page.
//
//	@Summary		Get a sponsor booth
//	@Description	The sponsor a booth QR points at, and whether the caller shared their profile there
//	@Tags			directory
//	@Produce		json
//	@Param			sponsorID	path		string	true	"Sponsor ID"
//	@Success		200			{object}	DirectoryBoothResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/sponsors/{sponsorID} [get]
func (app *application) getDirectoryBoothHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	app.writeDirectoryBooth(w, r, user)
}

// shareDirectoryBoothHandler shares the caller's profile with a sponsor.
//
//	@Summary		Share profile at a sponsor booth
//	@Description	Lets this sponsor see the caller's application and resume in the sponsor portal, as if they had ticked the consent box. Hackers only, once checked in at the event.
//	@Tags			directory
//	@Produce		json
//	@Param			sponsorID	path		string	true	"Sponsor ID"
//	@Success		200			{object}	DirectoryBoothResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/sponsors/{sponsorID}/share [put]
func (app *application) shareDirectoryBoothHandler(w http.ResponseWriter, r *http.Request) {
	app.setDirectoryBoothShare(w, r, true)
}

// unshareDirectoryBoothHandler withdraws the caller's booth share.
//
//	@Summary		Stop sharing profile with a sponsor
//	@Description	Withdraws a booth share, so the sponsor no longer sees the caller unless they ticked the consent box. Hackers only.
//	@Tags			directory
//	@Produce		json
//	@Param			sponsorID	path		string	true	"Sponsor ID"
//	@Success		200			{object}	DirectoryBoothResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/sponsors/{sponsorID}/share [delete]
func (app *application) unshareDirectoryBoothHandler(w http.ResponseWriter, r *http.Request) {
	app.setDirectoryBoothShare(w, r, false)
}

func (app *application) setDirectoryBoothShare(w http.ResponseWriter, r *http.Request, share bool) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if user.Role != store.RoleHacker {
		app.forbiddenResponse(w, r, errors.New("only hackers can share their profile with a sponsor"))
		return
	}
	sponsorID := chi.URLParam(r, "sponsorID")
	if Validate.Var(sponsorID, "uuid") != nil {
		app.notFoundResponse(w, r, store.ErrNotFound)
		return
	}

	var err error
	if share {
		err = app.store.Sponsors.ShareBooth(r.Context(), sponsorID, user.ID)
	} else {
		err = app.store.Sponsors.UnshareBooth(r.Context(), sponsorID, user.ID)
	}
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		if errors.Is(err, store.ErrNotCheckedIn) {
			app.forbiddenResponse(w, r, errors.New("check in at the event before sharing at a booth"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	app.writeDirectoryBooth(w, r, user)
}
