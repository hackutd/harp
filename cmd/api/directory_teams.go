package main

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/hackutd/harp/internal/store"
)

// The directory's Teams tab: every team, read only. Members show only when
// their directory card would; the rest count towards the team's size.

// directoryTeamsPageSize keeps a page's member photos (four a team) inside
// the photo rate limit's bucket.
const directoryTeamsPageSize = 12

type DirectoryTeamResponse struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	PhotoURL *string `json:"photo_url"`
	// Size counts everyone on the team, listed or not.
	Size int `json:"size"`
	// Full: members and unanswered invites have reached the team cap.
	Full bool `json:"full"`
	// Members are the ones with a card the caller could open.
	Members []DirectoryMemberResponse `json:"members"`
}

type DirectoryTeamsResponse struct {
	Teams    []DirectoryTeamResponse `json:"teams"`
	Total    int                     `json:"total"`
	PageSize int                     `json:"page_size"`
}

var errTeamsNotForSponsors = errors.New("teams aren't shown to sponsors")

// listDirectoryTeamsHandler lists teams for the directory's Teams tab.
//
//	@Summary		List teams (Directory)
//	@Description	Every team, the caller's own first and then open ones, searched by team name or a member's name. Members appear only when their directory card is visible to the caller; size counts everyone. Not for sponsors.
//	@Tags			directory
//	@Produce		json
//	@Param			q		query		string	false	"Search team or member names"
//	@Param			offset	query		int		false	"Teams to skip"
//	@Success		200		{object}	DirectoryTeamsResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/teams [get]
func (app *application) listDirectoryTeamsHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if user.Role == store.RoleSponsor {
		app.forbiddenMessageResponse(w, r, errTeamsNotForSponsors)
		return
	}

	qs := r.URL.Query()
	q := qs.Get("q")
	if len(q) > 100 {
		app.badRequestResponse(w, r, errors.New("q is too long"))
		return
	}
	offset := 0
	if v := qs.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > directoryMaxOffset {
			app.badRequestResponse(w, r, errors.New("offset must be a non-negative number"))
			return
		}
		offset = n
	}

	organizer := isOrganizer(user)
	teams, total, err := app.store.Directory.ListTeams(r.Context(), user.ID, organizer, q, directoryTeamsPageSize, offset)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	resp := DirectoryTeamsResponse{Teams: make([]DirectoryTeamResponse, len(teams)), Total: total, PageSize: directoryTeamsPageSize}
	if len(teams) == 0 {
		if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
			app.internalServerError(w, r, err)
		}
		return
	}

	ids := make([]string, len(teams))
	byID := make(map[string]*DirectoryTeamResponse, len(teams))
	for i, t := range teams {
		ids[i] = t.ID
		resp.Teams[i] = DirectoryTeamResponse{
			ID:       t.ID,
			Name:     t.Name,
			PhotoURL: app.photoURL(r.Context(), t.PhotoPath, nil),
			Size:     t.Size,
			Full:     t.Full,
			Members:  []DirectoryMemberResponse{},
		}
		byID[t.ID] = &resp.Teams[i]
	}
	// The same visibility rules as the directory itself, so a hidden card stays hidden.
	members, _, err := app.store.Directory.ListMembers(r.Context(), user.ID, organizer,
		store.DirectoryFilter{TeamIDs: ids, Limit: len(ids) * store.TeamMaxSize})
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	for i := range members {
		if m := &members[i]; m.TeamID != nil && byID[*m.TeamID] != nil {
			byID[*m.TeamID].Members = append(byID[*m.TeamID].Members, newDirectoryMemberResponse(m))
		}
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}
