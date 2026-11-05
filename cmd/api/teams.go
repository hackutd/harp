package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

// Teams. A hacker who passes the directory's RSVP rule invites teammates by
// their Harp email; an invitee joins by accepting. Hardware requests, 3D
// prints and per-team sponsor codes are all filed for the team, and a hacker
// who files with no team gets one of their own.

const (
	teamNameMinLen = 2
	teamNameMaxLen = 32
	// teamPushTTL is how long a push service may hold a team notification.
	teamPushTTL = 24 * time.Hour
	// teamInviteURL is where an invitee answers: the dashboard's invite card.
	teamInviteURL = "/app"
	teamPageURL   = "/app/profile"
	// teamPhotoFolder holds team photos, outside hackathons/{slug}/ like
	// profile photos.
	teamPhotoFolder = "team-photos"
)

type TeamMemberView struct {
	store.TeamMember
	PhotoURL *string `json:"photo_url,omitempty"`
}

type TeamView struct {
	ID        string             `json:"id"`
	Name      string             `json:"name"`
	PhotoURL  *string            `json:"photo_url"`
	Members   []TeamMemberView   `json:"members"`
	Invites   []store.TeamInvite `json:"invites"`
	CreatedAt time.Time          `json:"created_at"`
}

// TeamInviteView is an invite waiting on the caller, with the team's photo.
type TeamInviteView struct {
	store.TeamInvite
	TeamPhotoURL *string `json:"team_photo_url"`
}

type MyTeamResponse struct {
	// Team is nil until the caller is on one.
	Team *TeamView `json:"team"`
	// Invites are the ones waiting on the caller.
	Invites     []TeamInviteView `json:"invites"`
	MaxTeamSize int              `json:"max_team_size"`
}

type TeamsListResponse struct {
	Teams []TeamView `json:"teams"`
}

// teamView signs the team's photo and, with memberPhotos, each member's. On
// Cloud Run every signature is a call to Google, so lists that never show
// member photos skip them.
func (app *application) teamView(ctx context.Context, t *store.Team, memberPhotos bool) *TeamView {
	v := &TeamView{
		ID:        t.ID,
		Name:      t.Name,
		PhotoURL:  app.photoURL(ctx, t.PhotoPath, nil),
		Members:   make([]TeamMemberView, len(t.Members)),
		Invites:   t.Invites,
		CreatedAt: t.CreatedAt,
	}
	for i, m := range t.Members {
		v.Members[i] = TeamMemberView{TeamMember: m}
		if memberPhotos {
			v.Members[i].PhotoURL = app.photoURL(ctx, m.PhotoPath, m.ProfilePictureURL)
		}
	}
	return v
}

// myTeamResponse is the caller's team and the invites waiting on them; every
// team route answers with it so the portal just swaps it in.
func (app *application) myTeamResponse(ctx context.Context, userID string) (MyTeamResponse, error) {
	resp := MyTeamResponse{Invites: []TeamInviteView{}, MaxTeamSize: store.TeamMaxSize}
	team, err := app.store.Teams.GetForUser(ctx, userID)
	switch {
	case err == nil:
		resp.Team = app.teamView(ctx, team, true)
	case !errors.Is(err, store.ErrNotFound):
		return resp, err
	}
	invites, err := app.store.Teams.ListInvitesFor(ctx, userID)
	if err != nil {
		return resp, err
	}
	for _, i := range invites {
		resp.Invites = append(resp.Invites, TeamInviteView{TeamInvite: i, TeamPhotoURL: app.photoURL(ctx, i.TeamPhotoPath, nil)})
	}
	return resp, nil
}

func (app *application) writeMyTeam(w http.ResponseWriter, r *http.Request, userID string, status int) {
	resp, err := app.myTeamResponse(r.Context(), userID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, status, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// teamStoreError maps the team store's refusals onto responses.
func (app *application) teamStoreError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrTeamNameTaken), errors.Is(err, store.ErrTeamFull),
		errors.Is(err, store.ErrAlreadyOnTeam), errors.Is(err, store.ErrTeamAlreadyMember),
		errors.Is(err, store.ErrTeamAlreadyInvite):
		app.conflictResponse(w, r, err)
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, err)
	default:
		app.internalServerError(w, r, err)
	}
}

// requireTeamAccess admits hackers who pass the directory's RSVP rule.
func (app *application) requireTeamAccess(w http.ResponseWriter, r *http.Request) (*store.User, bool) {
	user, _, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return nil, false
	}
	if user.Role != store.RoleHacker {
		app.forbiddenMessageResponse(w, r, errTeamsForHackers)
		return nil, false
	}
	return user, true
}

// errTeamsForHackers refuses organizers; super admins only see a preview.
var errTeamsForHackers = errors.New("teams are for hackers; super admins can only preview them")

// cleanTeamName trims and collapses spaces, then checks the length.
func cleanTeamName(name string) (string, error) {
	name = strings.Join(strings.Fields(name), " ")
	if n := utf8.RuneCountInString(name); n < teamNameMinLen || n > teamNameMaxLen {
		return "", fmt.Errorf("a team name is %d to %d characters", teamNameMinLen, teamNameMaxLen)
	}
	return name, nil
}

// firstName is the first name on userID's application, or "".
func (app *application) firstName(ctx context.Context, userID string) string {
	a, err := app.store.Application.GetByUserID(ctx, userID)
	if err != nil {
		return ""
	}
	var responses map[string]any
	if json.Unmarshal(a.Responses, &responses) != nil {
		return ""
	}
	first, _ := responses["first_name"].(string)
	return strings.TrimSpace(first)
}

// ensureTeam returns the caller's team, making them a team of one ("Ada's
// team") when they have none.
func (app *application) ensureTeam(ctx context.Context, user *store.User) (*store.Team, error) {
	team, err := app.store.Teams.GetForUser(ctx, user.ID)
	if !errors.Is(err, store.ErrNotFound) {
		return team, err
	}
	base := app.firstName(ctx, user.ID)
	if base == "" {
		base, _, _ = strings.Cut(user.Email, "@")
	}
	if r := []rune(base); len(r) > teamNameMaxLen-10 {
		base = string(r[:teamNameMaxLen-10])
	}
	return app.store.Teams.EnsureForUser(ctx, user.ID, base+"'s team")
}

// teamMemberIDs lists a team's members, the caller first.
func teamMemberIDs(team *store.Team, callerID string) []string {
	ids := []string{callerID}
	for _, m := range team.Members {
		if m.UserID != callerID {
			ids = append(ids, m.UserID)
		}
	}
	return ids
}

func memberName(m store.TeamMember) string {
	if m.FirstName != nil && strings.TrimSpace(*m.FirstName) != "" {
		return strings.TrimSpace(*m.FirstName)
	}
	return m.Email
}

// getMyTeamHandler returns the caller's team and the invites waiting on them.
//
//	@Summary		Get my team
//	@Description	The caller's team (members, unanswered invites it sent, photo) or null, and the invites waiting on the caller. For hackers with a confirmed RSVP; a super admin gets their own (empty) answer as a preview.
//	@Tags			teams
//	@Produce		json
//	@Success		200	{object}	MyTeamResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me [get]
func (app *application) getMyTeamHandler(w http.ResponseWriter, r *http.Request) {
	// Super admins preview the profile's team section; every change stays
	// hacker-only.
	if u := getUserFromContext(r.Context()); u != nil && u.Role == store.RoleSuperAdmin {
		app.writeMyTeam(w, r, u.ID, http.StatusOK)
		return
	}
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

type TeamNamePayload struct {
	Name string `json:"name" validate:"required,max=200"`
}

// createTeamHandler starts a team with the caller on it.
//
//	@Summary		Create a team
//	@Description	Starts a team with the caller as its one member. Names are unique ignoring case, 2 to 32 characters.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			team	body		TeamNamePayload	true	"Team name"
//	@Success		201		{object}	MyTeamResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"Name taken, or the caller is already on a team"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams [post]
func (app *application) createTeamHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	name, ok := app.readTeamName(w, r)
	if !ok {
		return
	}
	if _, err := app.store.Teams.Create(r.Context(), user.ID, name); err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.writeMyTeam(w, r, user.ID, http.StatusCreated)
}

func (app *application) readTeamName(w http.ResponseWriter, r *http.Request) (string, bool) {
	var req TeamNamePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return "", false
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return "", false
	}
	name, err := cleanTeamName(req.Name)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return "", false
	}
	return name, true
}

// myTeam loads the caller's team, answering 404 when they have none.
func (app *application) myTeam(w http.ResponseWriter, r *http.Request, user *store.User) (*store.Team, bool) {
	team, err := app.store.Teams.GetForUser(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("you're not on a team"))
			return nil, false
		}
		app.internalServerError(w, r, err)
		return nil, false
	}
	return team, true
}

// renameTeamHandler renames the caller's team.
//
//	@Summary		Rename my team
//	@Description	Anyone on the team can rename it. Names are unique ignoring case, 2 to 32 characters.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			team	body		TeamNamePayload	true	"New name"
//	@Success		200		{object}	MyTeamResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"Name taken"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me [put]
func (app *application) renameTeamHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	name, ok := app.readTeamName(w, r)
	if !ok {
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	if err := app.store.Teams.Rename(r.Context(), team.ID, name); err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

// leaveTeamHandler takes the caller off their team.
//
//	@Summary		Leave my team
//	@Description	Takes the caller off their team. A team left empty is deleted. Requests the team already filed stay with it.
//	@Tags			teams
//	@Produce		json
//	@Success		200	{object}	MyTeamResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me/leave [post]
func (app *application) leaveTeamHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	photo, err := app.store.Teams.RemoveMember(r.Context(), team.ID, user.ID)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.deleteTeamPhoto(photo)
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

type TeamInvitePayload struct {
	Email string `json:"email" validate:"required,email,max=254"`
}

// inviteToTeamHandler invites a hacker to the caller's team by email.
//
//	@Summary		Invite a teammate
//	@Description	Invites a hacker with a confirmed RSVP by the email they use on Harp. They hear by push, in their feed and by email, and join by accepting. Members and unanswered invites together stay within 4. A caller with no team gets one of their own first.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			invite	body		TeamInvitePayload	true	"Invitee's email"
//	@Success		201		{object}	MyTeamResponse
//	@Failure		400		{object}	object{error=string}	"No such hacker, or no confirmed RSVP"
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"Team full, already on it, or already invited"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me/invites [post]
func (app *application) inviteToTeamHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	var req TeamInvitePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == strings.ToLower(user.Email) {
		app.badRequestResponse(w, r, errors.New("that's you"))
		return
	}
	found, err := app.store.Hardware.ResolveTeam(r.Context(), []string{email})
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if len(found) == 0 {
		app.badRequestResponse(w, r, fmt.Errorf("%s doesn't have a Harp account", email))
		return
	}
	invitee := found[0]
	if invitee.Role != store.RoleHacker || !invitee.Member {
		app.badRequestResponse(w, r, fmt.Errorf("%s isn't a hacker with a confirmed RSVP", email))
		return
	}

	team, err := app.ensureTeam(r.Context(), user)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	invite, err := app.store.Teams.Invite(r.Context(), team.ID, user.ID, invitee.UserID)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	// A repeat within the hour still shows on their dashboard, just quietly.
	if ok, _ := app.inviteNotices.Allow(user.ID + ":" + invitee.UserID); !ok {
		app.writeMyTeam(w, r, user.ID, http.StatusCreated)
		return
	}

	inviter := user.Email
	for _, m := range team.Members {
		if m.UserID == user.ID {
			inviter = memberName(m)
		}
	}
	app.notifyUser(r.Context(), invitee.UserID, inviter+" invited you to "+team.Name,
		"Open Harp to join the team.", teamInviteURL, teamPushTTL)
	inviteeName := ""
	if invite.InviteeFirstName != nil {
		inviteeName = strings.TrimSpace(*invite.InviteeFirstName)
	}
	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		data := mailer.TemplateData{TeamName: team.Name, InvitedBy: inviter}
		if err := app.mailer.SendKeyEmail(invitee.Email, inviteeName, mailer.KeyTeamInvite, data); err != nil {
			app.logger.Errorw("failed to send team invite email", "error", err, "user_id", invitee.UserID)
		}
	}()

	app.writeMyTeam(w, r, user.ID, http.StatusCreated)
}

// cancelTeamInviteHandler withdraws an invite the caller's team sent.
//
//	@Summary		Cancel a team invite
//	@Description	Anyone on the team can withdraw an unanswered invite, freeing its spot.
//	@Tags			teams
//	@Produce		json
//	@Param			inviteID	path		string	true	"Invite ID"
//	@Success		200			{object}	MyTeamResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me/invites/{inviteID} [delete]
func (app *application) cancelTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	if err := app.store.Teams.CancelInvite(r.Context(), team.ID, chi.URLParam(r, "inviteID")); err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

// acceptTeamInviteHandler joins the inviting team.
//
//	@Summary		Accept a team invite
//	@Description	Joins the inviting team, leaving the caller's old team (deleted if that empties it) and dropping their other invites. The team hears the caller joined.
//	@Tags			teams
//	@Produce		json
//	@Param			inviteID	path		string	true	"Invite ID"
//	@Success		200			{object}	MyTeamResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"The team is full"
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/invites/{inviteID}/accept [post]
func (app *application) acceptTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	team, oldPhoto, err := app.store.Teams.AcceptInvite(r.Context(), chi.URLParam(r, "inviteID"), user.ID)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.deleteTeamPhoto(oldPhoto)
	joiner := user.Email
	for _, m := range team.Members {
		if m.UserID == user.ID {
			joiner = memberName(m)
		}
	}
	for _, m := range team.Members {
		if m.UserID != user.ID {
			app.notifyUser(r.Context(), m.UserID, joiner+" joined "+team.Name,
				"Your team now has "+fmt.Sprint(len(team.Members))+" people.", teamPageURL, teamPushTTL)
		}
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

// declineTeamInviteHandler turns an invite down. The team isn't told.
//
//	@Summary		Decline a team invite
//	@Description	Drops an invite waiting on the caller. Silent: the team just sees the invite go.
//	@Tags			teams
//	@Produce		json
//	@Param			inviteID	path		string	true	"Invite ID"
//	@Success		200			{object}	MyTeamResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/invites/{inviteID}/decline [post]
func (app *application) declineTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	if err := app.store.Teams.DeclineInvite(r.Context(), chi.URLParam(r, "inviteID"), user.ID); err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

// teamPhotoObjectTeam returns the team a photo object belongs to, and whether
// the path has the shape this API issues: team-photos/{teamID}/{random}.{ext}.
func teamPhotoObjectTeam(objectPath string) (string, bool) {
	parts := strings.Split(objectPath, "/")
	if len(parts) != 3 || parts[0] != teamPhotoFolder || parts[1] == "" {
		return "", false
	}
	name, ext, ok := strings.Cut(parts[2], ".")
	if !ok || len(name) != randomResumeObjectIDBytes*2 || !isLowerHex(name) {
		return "", false
	}
	for _, e := range userPhotoContentTypes {
		if e == ext {
			return parts[1], true
		}
	}
	return "", false
}

// teamPhotoUploadURLHandler returns a signed upload URL for the team photo.
//
//	@Summary		Get team photo upload URL
//	@Description	A signed GCS upload URL for the caller's team photo. Upload the image, then pass photo_path to PUT /teams/me/photo.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			upload	body		UserPhotoUploadURLPayload	true	"Content type"
//	@Success		200		{object}	UserPhotoUploadURLResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me/photo-upload-url [post]
func (app *application) teamPhotoUploadURLHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	var req UserPhotoUploadURLPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "photo uploads are not configured")
		return
	}
	randomID, err := randomHex(randomResumeObjectIDBytes)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	objectPath := fmt.Sprintf("%s/%s/%s.%s", teamPhotoFolder, team.ID, randomID, userPhotoContentTypes[req.ContentType])
	uploadURL, err := app.gcsClient.GenerateImageUploadURL(r.Context(), objectPath, req.ContentType)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, UserPhotoUploadURLResponse{UploadURL: uploadURL, PhotoPath: objectPath}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setTeamPhotoHandler makes an uploaded image the team photo.
//
//	@Summary		Set team photo
//	@Description	Anyone on the team sets its photo to an image uploaded through POST /teams/me/photo-upload-url.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			photo	body		SetUserPhotoPayload	true	"Uploaded photo path"
//	@Success		200		{object}	MyTeamResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/teams/me/photo [put]
func (app *application) setTeamPhotoHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	var req SetUserPhotoPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	if owner, ok := teamPhotoObjectTeam(req.PhotoPath); !ok || owner != team.ID {
		app.badRequestResponse(w, r, errors.New("invalid photo_path"))
		return
	}
	app.replaceTeamPhoto(w, r, user, team, &req.PhotoPath)
}

// deleteTeamPhotoHandler removes the team photo.
//
//	@Summary	Remove team photo
//	@Tags		teams
//	@Produce	json
//	@Success	200	{object}	MyTeamResponse
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	404	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/teams/me/photo [delete]
func (app *application) deleteTeamPhotoHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := app.requireTeamAccess(w, r)
	if !ok {
		return
	}
	team, ok := app.myTeam(w, r, user)
	if !ok {
		return
	}
	app.replaceTeamPhoto(w, r, user, team, nil)
}

func (app *application) replaceTeamPhoto(w http.ResponseWriter, r *http.Request, user *store.User, team *store.Team, photoPath *string) {
	previous, err := app.store.Teams.SetPhoto(r.Context(), team.ID, photoPath)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	if previous != nil && (photoPath == nil || *previous != *photoPath) {
		app.deleteTeamPhoto(previous)
	}
	app.writeMyTeam(w, r, user.ID, http.StatusOK)
}

// deleteTeamPhoto removes a team photo nothing points at any more (replaced,
// or its team deleted) from storage, in the background.
func (app *application) deleteTeamPhoto(path *string) {
	if path == nil || *path == "" || app.gcsClient == nil {
		return
	}
	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		ctx, cancel := context.WithTimeout(context.Background(), userUploadDeleteTimeout)
		defer cancel()
		if err := app.gcsClient.DeleteObject(ctx, *path); err != nil && !errors.Is(err, gcs.ErrObjectNotExist) {
			app.logger.Warnw("failed to delete team photo", "path", *path, "error", err)
		}
	}()
}

// listTeamsHandler lists teams for organizers.
//
//	@Summary		List teams (Admin)
//	@Description	Every team with its members and unanswered invites, largest first, searched by team name or a member's name or email.
//	@Tags			admin/teams
//	@Produce		json
//	@Param			q	query		string	false	"Search"
//	@Success		200	{object}	TeamsListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/teams [get]
func (app *application) listTeamsHandler(w http.ResponseWriter, r *http.Request) {
	teams, err := app.store.Teams.List(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	// The Teams page shows team photos only.
	views := make([]TeamView, len(teams))
	for i := range teams {
		views[i] = *app.teamView(r.Context(), &teams[i], false)
	}
	if err := app.jsonResponse(w, http.StatusOK, TeamsListResponse{Teams: views}); err != nil {
		app.internalServerError(w, r, err)
	}
}
