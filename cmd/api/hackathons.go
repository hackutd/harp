package main

import (
	"net/http"

	"github.com/hackutd/harp/internal/store"
)

type HackathonListResponse struct {
	Hackathons []store.Hackathon `json:"hackathons"`
}

// listHackathonsHandler returns every hackathon HARP has run or is setting up.
//
//	@Summary		List hackathons (Super Admin)
//	@Description	Returns every hackathon, the current one first, then newest first. Name and dates come from each hackathon's own settings.
//	@Tags			superadmin/hackathons
//	@Produce		json
//	@Success		200	{object}	HackathonListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/hackathons [get]
func (app *application) listHackathonsHandler(w http.ResponseWriter, r *http.Request) {
	hackathons, err := app.store.Hackathon.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, HackathonListResponse{Hackathons: hackathons}); err != nil {
		app.internalServerError(w, r, err)
	}
}
