package main

import (
	"errors"
	"net/http"

	"github.com/hackutd/harp/internal/store"
)

type SponsorNotesResponse struct {
	Notes []store.SponsorApplicantNote `json:"notes"`
}

type SponsorNotePayload struct {
	// Blank deletes the author's note.
	Notes string `json:"notes" validate:"max=5000"`
}

type SponsorStarPayload struct {
	Starred *bool `json:"starred" validate:"required"`
}

type SponsorStarResponse struct {
	Starred bool `json:"starred"`
}

type SponsorViewedPayload struct {
	Viewed *bool `json:"viewed" validate:"required"`
}

type SponsorViewedResponse struct {
	Viewed bool `json:"viewed"`
}

// requireSponsorTeam returns the signed-in sponsor's access, or writes a 403
// and returns nil for a super admin preview, which has no team to write for.
func (app *application) requireSponsorTeam(w http.ResponseWriter, r *http.Request) *store.SponsorAccess {
	access := getSponsorAccessFromContext(r.Context())
	if access == nil {
		app.forbiddenResponse(w, r, errors.New("the sponsor portal preview is read-only"))
	}
	return access
}

// listSponsorNotesHandler returns the sponsor team's notes on one applicant.
//
//	@Summary		List applicant notes (Sponsor)
//	@Description	Returns the notes everyone at the signed-in sponsor wrote on one consented applicant, latest first. Empty for a super admin preview.
//	@Tags			sponsor
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	SponsorNotesResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID}/notes [get]
func (app *application) listSponsorNotesHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}

	notes := []store.SponsorApplicantNote{}
	if sponsorID := sponsorIDFromContext(r.Context()); sponsorID != "" {
		notes, err = app.store.SponsorTeam.ListNotes(r.Context(), sponsorID, applicant.ID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorNotesResponse{Notes: notes}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// saveSponsorNoteHandler writes the signed-in recruiter's note on an applicant.
//
//	@Summary		Save my applicant note (Sponsor)
//	@Description	Saves the signed-in recruiter's note on one consented applicant, visible to everyone at their sponsor. A blank note deletes it. Returns the team's notes.
//	@Tags			sponsor
//	@Accept			json
//	@Produce		json
//	@Param			applicationID	path		string				true	"Application ID"
//	@Param			payload			body		SponsorNotePayload	true	"Note"
//	@Success		200				{object}	SponsorNotesResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID}/notes [put]
func (app *application) saveSponsorNoteHandler(w http.ResponseWriter, r *http.Request) {
	access := app.requireSponsorTeam(w, r)
	if access == nil {
		return
	}
	var payload SponsorNotePayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.StructCtx(r.Context(), payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}

	user := getUserFromContext(r.Context())
	if err := app.store.SponsorTeam.SaveNote(r.Context(), access.SponsorID, applicant.ID, user.ID, payload.Notes); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	notes, err := app.store.SponsorTeam.ListNotes(r.Context(), access.SponsorID, applicant.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorNotesResponse{Notes: notes}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setSponsorStarHandler stars or unstars an applicant for the sponsor's team.
//
//	@Summary		Star an applicant (Sponsor)
//	@Description	Stars or unstars one consented applicant for everyone at the signed-in sponsor
//	@Tags			sponsor
//	@Accept			json
//	@Produce		json
//	@Param			applicationID	path		string				true	"Application ID"
//	@Param			payload			body		SponsorStarPayload	true	"Star"
//	@Success		200				{object}	SponsorStarResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID}/star [put]
func (app *application) setSponsorStarHandler(w http.ResponseWriter, r *http.Request) {
	access := app.requireSponsorTeam(w, r)
	if access == nil {
		return
	}
	var payload SponsorStarPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.StructCtx(r.Context(), payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}

	user := getUserFromContext(r.Context())
	if err := app.store.SponsorTeam.SetStar(r.Context(), access.SponsorID, applicant.ID, user.ID, *payload.Starred); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorStarResponse{Starred: *payload.Starred}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setSponsorViewedHandler marks an applicant viewed, or not, for the team.
//
//	@Summary		Mark an applicant viewed (Sponsor)
//	@Description	Marks or unmarks one consented applicant as viewed for everyone at the signed-in sponsor, so a team can split the list
//	@Tags			sponsor
//	@Accept			json
//	@Produce		json
//	@Param			applicationID	path		string					true	"Application ID"
//	@Param			payload			body		SponsorViewedPayload	true	"Viewed"
//	@Success		200				{object}	SponsorViewedResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID}/viewed [put]
func (app *application) setSponsorViewedHandler(w http.ResponseWriter, r *http.Request) {
	access := app.requireSponsorTeam(w, r)
	if access == nil {
		return
	}
	var payload SponsorViewedPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.StructCtx(r.Context(), payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}

	user := getUserFromContext(r.Context())
	if err := app.store.SponsorTeam.SetViewed(r.Context(), access.SponsorID, applicant.ID, user.ID, *payload.Viewed); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorViewedResponse{Viewed: *payload.Viewed}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type SponsorTeamMemberResponse struct {
	store.SponsorTeamMember
	// PhotoURL is their directory card's picture, only when the card can be
	// opened (display_name is set).
	PhotoURL *string `json:"photo_url"`
}

type SponsorTeamResponse struct {
	Members []SponsorTeamMemberResponse `json:"members"`
}

// listSponsorTeamHandler lists everyone signed in for the same sponsor.
//
//	@Summary		List my sponsor team (Sponsor)
//	@Description	Returns every sponsor user whose active access belongs to the signed-in sponsor, the caller included, with their directory card's name and picture when others can open it. Empty for a super admin preview.
//	@Tags			sponsor
//	@Produce		json
//	@Success		200	{object}	SponsorTeamResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/team [get]
func (app *application) listSponsorTeamHandler(w http.ResponseWriter, r *http.Request) {
	resp := SponsorTeamResponse{Members: []SponsorTeamMemberResponse{}}
	if sponsorID := sponsorIDFromContext(r.Context()); sponsorID != "" {
		members, err := app.store.SponsorTeam.ListMembers(r.Context(), sponsorID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		for _, m := range members {
			item := SponsorTeamMemberResponse{SponsorTeamMember: m}
			if m.DisplayName != nil {
				item.PhotoURL = newDirectoryMemberResponse(&store.DirectoryMember{
					UserID: m.UserID, PhotoPath: m.PhotoPath, ProfilePictureURL: m.ProfilePictureURL,
				}).PhotoThumbURL
			}
			resp.Members = append(resp.Members, item)
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}
