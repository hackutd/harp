package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"golang.org/x/sync/errgroup"
)

// The directory lists every hacker with a confirmed RSVP (or a promoted
// walk-in), organizers, and sponsors with active access, so they can find
// each other before the event. Discord and the "How to reach you" contacts
// only show once both sides have connected. Organizers can also hide hacker
// and sponsor cards.

const (
	// directoryMaxPendingRequests caps a hacker's unanswered connect requests.
	directoryMaxPendingRequests = 50
	directoryPushTimeout        = 30 * time.Second
	// directoryPushTTL: a connect request is still worth delivering a day late.
	directoryPushTTL  = 24 * time.Hour
	directoryPageSize = 40
	// directoryMaxPageSize bounds limit; the portal asks for a whole number of grid rows.
	directoryMaxPageSize = 60
	directoryMaxOffset   = 400000
)

type DirectoryStatusResponse struct {
	// Access shows the Directory tab.
	Access          bool `json:"access"`
	Welcomed        bool `json:"welcomed"`
	PendingRequests int  `json:"pending_requests"`
}

type DirectoryMemberResponse struct {
	store.DirectoryMember
	PhotoURL *string `json:"photo_url"`
	// PhotoThumbURL is a smaller photo_url, for grid cards and avatars.
	PhotoThumbURL *string `json:"photo_thumb_url"`
}

type DirectoryListResponse struct {
	Members []DirectoryMemberResponse `json:"members"`
	// Total is how many members match the filters, across every page.
	Total    int `json:"total"`
	PageSize int `json:"page_size"`
	// Listed counts the cards others see, the caller's own included.
	Listed int `json:"listed"`
	// Companies are the listed sponsors' companies, for the filter.
	Companies []string `json:"companies"`
	// Me is the caller's own card, which the list leaves out.
	Me *DirectoryMemberResponse `json:"me"`
}

type DirectoryMeResponse struct {
	Member        DirectoryMemberResponse `json:"member"`
	DiscordLocked bool                    `json:"discord_locked"`
	Hidden        bool                    `json:"hidden"`
}

type UpdateDirectoryProfilePayload struct {
	DisplayName string `json:"display_name" validate:"required,max=40"`
	Pronouns    string `json:"pronouns" validate:"max=30"`
	// Title is only kept for organizers and sponsors.
	Title              string               `json:"title" validate:"max=60"`
	IcebreakerQuestion string               `json:"icebreaker_question" validate:"max=60"`
	IcebreakerAnswer   string               `json:"icebreaker_answer" validate:"max=280"`
	Skills             []string             `json:"skills" validate:"max=3,dive,max=40"`
	Interests          []string             `json:"interests" validate:"max=5,dive,max=40"`
	Pace               *store.DirectoryPace `json:"pace" validate:"omitempty,oneof=vibing steady locked_in no_sleep"`
	// TeammatesWanted is 0-3: teams are capped at 4 hackers. Pace and
	// TeammatesWanted are only kept for hackers.
	TeammatesWanted *int                     `json:"teammates_wanted" validate:"omitempty,min=0,max=3"`
	Contacts        []store.DirectoryContact `json:"contacts" validate:"max=6,dive"`
	// DiscordUsername is only accepted from members without an RSVP Discord.
	DiscordUsername *string `json:"discord_username" validate:"omitempty,max=40"`
}

type DirectoryConnectPayload struct {
	Note string `json:"note" validate:"max=200"`
}

type DirectoryHiddenPayload struct {
	Hidden bool `json:"hidden"`
}

// isOrganizer: admins and super admins, who also moderate the directory.
func isOrganizer(user *store.User) bool {
	return roleLevel[user.Role] >= roleLevel[store.RoleAdmin]
}

// directoryAccess loads user's directory status and whether they may use the
// directory: organizers always, hackers with a confirmed RSVP, and sponsors
// while their access is active.
func (app *application) directoryAccess(ctx context.Context, user *store.User) (bool, *store.DirectoryStatus, error) {
	status, err := app.store.Directory.GetStatus(ctx, user.ID)
	if err != nil {
		return false, nil, err
	}
	switch {
	case isOrganizer(user):
		return true, status, nil
	case user.Role == store.RoleHacker:
		return status.Member, status, nil
	case user.Role == store.RoleSponsor:
		_, err := app.store.SponsorAccess.FindActive(ctx, user.Email)
		if errors.Is(err, store.ErrNotFound) {
			return false, status, nil
		}
		return err == nil, status, err
	}
	return false, status, nil
}

// DirectoryAccessMiddleware admits whoever directoryAccess allows. Everyone
// else gets 403.
func (app *application) DirectoryAccessMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
			return
		}
		access, _, err := app.directoryAccess(r.Context(), user)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if !access {
			app.forbiddenResponse(w, r, errors.New("the directory opens once you RSVP"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// directoryPhotoURL is the picture for a member card. An uploaded photo goes
// through the directory redirect, versioned so a new photo isn't cached; a
// Google picture is already a public URL.
func directoryPhotoURL(m *store.DirectoryMember) *string {
	if m.PhotoPath != nil && *m.PhotoPath != "" {
		sum := sha256.Sum256([]byte(*m.PhotoPath))
		url := fmt.Sprintf("/v1/directory/%s/photo?v=%s", m.UserID, hex.EncodeToString(sum[:6]))
		return &url
	}
	if m.ProfilePictureURL != nil && *m.ProfilePictureURL != "" {
		return m.ProfilePictureURL
	}
	return nil
}

func newDirectoryMemberResponse(m *store.DirectoryMember) DirectoryMemberResponse {
	resp := DirectoryMemberResponse{DirectoryMember: *m, PhotoURL: directoryPhotoURL(m)}
	resp.PhotoThumbURL = resp.PhotoURL
	if m.PhotoPath != nil && *m.PhotoPath != "" {
		thumb := *resp.PhotoURL + "&size=thumb"
		resp.PhotoThumbURL = &thumb
	}
	return resp
}

// directoryName is how a member is named to others.
func directoryName(m *store.DirectoryMember) string {
	if m.DisplayName != nil && *m.DisplayName != "" {
		return *m.DisplayName
	}
	if m.FirstName != nil && *m.FirstName != "" {
		return *m.FirstName
	}
	return "A hacker"
}

// getDirectoryStatusHandler tells the portal whether to show the Directory.
//
//	@Summary		Get directory status
//	@Description	Whether the caller can open the directory (a confirmed RSVP, a promoted walk-in, an organizer, or a sponsor with active access), whether they've seen the welcome, and how many connect requests are waiting on them
//	@Tags			directory
//	@Produce		json
//	@Success		200	{object}	DirectoryStatusResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/status [get]
func (app *application) getDirectoryStatusHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	access, status, err := app.directoryAccess(r.Context(), user)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	resp := DirectoryStatusResponse{}
	if access {
		resp = DirectoryStatusResponse{Access: true, Welcomed: status.Welcomed, PendingRequests: status.PendingRequests}
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listDirectoryHandler returns one page of listed members.
//
//	@Summary		List directory members
//	@Description	One page of members (hackers with a confirmed RSVP, organizers, sponsors) who have saved a card with a display name, as the caller sees them, shuffled by seed. The caller's own card comes separately as me. Discord and contacts are only filled for the caller and their accepted connections. Organizers also see hidden members. Interests match any of those given; the other repeated filters match one of their values.
//	@Tags			directory
//	@Produce		json
//	@Param			offset		query		int			false	"Members to skip"
//	@Param			limit		query		int			false	"Page size, 1-60 (default 40)"
//	@Param			seed		query		string		false	"Shuffle seed, kept for a browsing session"
//	@Param			q			query		string		false	"Search name, pronouns, title, company, skills and interests"
//	@Param			tab			query		string		false	"requests, connections, discover (everyone you aren't connected with), or booth (sponsors: who shared at your booth)"	Enums(all, requests, connections, discover, booth)
//	@Param			role		query		[]string	false	"hacker, organizer or sponsor"																							collectionFormat(multi)
//	@Param			company		query		[]string	false	"Sponsor company"																										collectionFormat(multi)
//	@Param			pace		query		[]string	false	"Weekend pace"																											collectionFormat(multi)
//	@Param			teammates	query		[]int		false	"Teammates wanted, 0-3"																									collectionFormat(multi)
//	@Param			interest	query		[]string	false	"Interest"																												collectionFormat(multi)
//	@Success		200			{object}	DirectoryListResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory [get]
func (app *application) listDirectoryHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	qs := r.URL.Query()
	filter := store.DirectoryFilter{
		Query:     qs.Get("q"),
		Interests: qs["interest"],
		Paces:     qs["pace"],
		Roles:     qs["role"],
		Companies: qs["company"],
		Tab:       qs.Get("tab"),
		Seed:      qs.Get("seed"),
		Limit:     directoryPageSize,
	}
	if filter.Tab == "all" {
		filter.Tab = ""
	}
	switch filter.Tab {
	case "", "requests", "connections", "discover":
	case "booth":
		// Only a sponsor has a booth: theirs is the one their access belongs to.
		if user.Role != store.RoleSponsor {
			app.badRequestResponse(w, r, errors.New("only sponsors have booth visitors"))
			return
		}
		access, err := app.store.SponsorAccess.FindActive(r.Context(), user.Email)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		filter.BoothSponsorID = access.SponsorID
	default:
		app.badRequestResponse(w, r, errors.New("tab must be all, requests, connections, discover or booth"))
		return
	}
	if len(filter.Query) > 100 || len(filter.Seed) > 64 {
		app.badRequestResponse(w, r, errors.New("q or seed is too long"))
		return
	}
	for _, v := range qs["teammates"] {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 3 {
			app.badRequestResponse(w, r, errors.New("teammates must be 0-3"))
			return
		}
		filter.Teammates = append(filter.Teammates, n)
	}
	if v := qs.Get("offset"); v != "" {
		offset, err := strconv.Atoi(v)
		if err != nil || offset < 0 || offset > directoryMaxOffset {
			app.badRequestResponse(w, r, errors.New("offset must be a non-negative number"))
			return
		}
		filter.Offset = offset
	}
	if v := qs.Get("limit"); v != "" {
		limit, err := strconv.Atoi(v)
		if err != nil || limit < 1 || limit > directoryMaxPageSize {
			app.badRequestResponse(w, r, fmt.Errorf("limit must be 1-%d", directoryMaxPageSize))
			return
		}
		filter.Limit = limit
	}

	// The page, the summary and your own card are independent, so they load
	// together rather than one round trip after another.
	var (
		members []store.DirectoryMember
		total   int
		summary *store.DirectorySummary
		me      *store.DirectoryMember
	)
	g, ctx := errgroup.WithContext(r.Context())
	g.Go(func() (err error) {
		members, total, err = app.store.Directory.ListMembers(ctx, user.ID, isOrganizer(user), filter)
		return err
	})
	g.Go(func() (err error) {
		summary, err = app.store.Directory.Summarize(ctx, user.ID)
		return err
	})
	g.Go(func() error {
		m, err := app.store.Directory.GetMember(ctx, user.ID, user.ID)
		if errors.Is(err, store.ErrNotFound) {
			return nil
		}
		me = m
		return err
	})
	if err := g.Wait(); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := DirectoryListResponse{
		Members:   make([]DirectoryMemberResponse, len(members)),
		Total:     total,
		PageSize:  filter.Limit,
		Listed:    summary.Listed,
		Companies: summary.Companies,
	}
	for i := range members {
		resp.Members[i] = newDirectoryMemberResponse(&members[i])
	}
	if me != nil {
		mine := newDirectoryMemberResponse(me)
		resp.Me = &mine
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getDirectoryMemberHandler returns one member, for a link to their card.
//
//	@Summary		Get a directory member
//	@Description	One member as the caller sees them. Hidden members are only visible to organizers.
//	@Tags			directory
//	@Produce		json
//	@Param			userID	path		string	true	"Member user ID"
//	@Success		200		{object}	DirectoryMemberResponse
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID} [get]
func (app *application) getDirectoryMemberHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	member, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}
	app.writeDirectoryMemberResponse(w, r, member)
}

func (app *application) writeMyDirectoryProfile(w http.ResponseWriter, r *http.Request, user *store.User, status int) {
	member, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.forbiddenResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	self, err := app.store.Directory.GetSelf(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, status, DirectoryMeResponse{
		Member:        newDirectoryMemberResponse(member),
		DiscordLocked: self.DiscordLocked,
		Hidden:        self.Hidden,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getMyDirectoryProfileHandler returns the caller's own card.
//
//	@Summary		Get my directory profile
//	@Description	The caller's own directory card with their Discord and contacts, and whether Discord is locked to the RSVP
//	@Tags			directory
//	@Produce		json
//	@Success		200	{object}	DirectoryMeResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me [get]
func (app *application) getMyDirectoryProfileHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

func optionalText(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func trimmedList(items []string) []string {
	out := []string{}
	for _, item := range items {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
}

// updateMyDirectoryProfileHandler saves the caller's card.
//
//	@Summary		Update my directory profile
//	@Description	Saves the caller's directory card. Discord can only be set by members whose RSVP has none (promoted walk-ins, organizers, sponsors). Pace and teammates are kept for hackers only, the title for organizers and sponsors only. Visibility is set separately, through PUT /directory/me/hidden.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			profile	body		UpdateDirectoryProfilePayload	true	"Directory profile"
//	@Success		200		{object}	DirectoryMeResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me [put]
func (app *application) updateMyDirectoryProfileHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req UpdateDirectoryProfilePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	profile := store.DirectoryProfile{
		DisplayName:        optionalText(req.DisplayName),
		Pronouns:           optionalText(req.Pronouns),
		IcebreakerQuestion: optionalText(req.IcebreakerQuestion),
		IcebreakerAnswer:   optionalText(req.IcebreakerAnswer),
		Skills:             trimmedList(req.Skills),
		Interests:          trimmedList(req.Interests),
		Contacts:           []store.DirectoryContact{},
	}
	if user.Role == store.RoleHacker {
		profile.Pace = req.Pace
		profile.TeammatesWanted = req.TeammatesWanted
	} else {
		profile.Title = optionalText(req.Title)
	}
	if profile.DisplayName == nil {
		app.badRequestResponse(w, r, errors.New("display_name is required"))
		return
	}
	if profile.IcebreakerAnswer != nil && profile.IcebreakerQuestion == nil {
		app.badRequestResponse(w, r, errors.New("pick an icebreaker question to answer"))
		return
	}
	for _, c := range req.Contacts {
		c.Label = strings.TrimSpace(c.Label)
		c.Value = strings.TrimSpace(c.Value)
		if c.Value == "" {
			continue
		}
		if c.Type != "other" {
			c.Label = ""
		}
		profile.Contacts = append(profile.Contacts, c)
	}

	var discord *string
	if req.DiscordUsername != nil {
		self, err := app.store.Directory.GetSelf(r.Context(), user.ID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if self.DiscordLocked {
			app.badRequestResponse(w, r, errors.New("discord comes from your RSVP and can't be changed here"))
			return
		}
		trimmed := strings.TrimSpace(*req.DiscordUsername)
		discord = &trimmed
	}

	// Recorded on every save, so the card keeps its company after access expires.
	var sponsorID *string
	if user.Role == store.RoleSponsor {
		access, err := app.store.SponsorAccess.FindActive(r.Context(), user.Email)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		sponsorID = &access.SponsorID
	}

	if err := app.store.Directory.UpsertProfile(r.Context(), user.ID, &profile, discord, sponsorID); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

// setMyDirectoryHiddenHandler hides or shows the caller's own card.
//
//	@Summary		Hide my directory card
//	@Description	Takes the caller's card out of the directory, or puts it back. Saved at once, apart from the rest of the card. While hidden they can still browse, but not send requests.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			hidden	body		DirectoryHiddenPayload	true	"Hidden flag"
//	@Success		200		{object}	DirectoryMeResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me/hidden [put]
func (app *application) setMyDirectoryHiddenHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryHiddenPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Directory.SetHiddenBySelf(r.Context(), user.ID, req.Hidden); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

// markDirectoryWelcomedHandler records that the caller saw the welcome.
//
//	@Summary		Mark directory welcome seen
//	@Description	Records that the caller has seen the directory welcome, so it isn't shown again on any device
//	@Tags			directory
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me/welcomed [post]
func (app *application) markDirectoryWelcomedHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if err := app.store.Directory.MarkWelcomed(r.Context(), user.ID); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getDirectoryPhotoHandler redirects to a member's photo.
//
//	@Summary		View a member's photo
//	@Description	Redirects to a signed URL for a directory member's photo, or their Google picture. 404 when they have none. size=thumb redirects to a copy at most 480x600, made on first request.
//	@Tags			directory
//	@Param			userID	path	string	true	"Member user ID"
//	@Param			size	query	string	false	"thumb for the small copy"	Enums(thumb)
//	@Success		302
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/photo [get]
func (app *application) getDirectoryPhotoHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	member, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}
	resolve := app.photoURL
	if r.URL.Query().Get("size") == "thumb" {
		resolve = app.photoThumbURL
	}
	url := resolve(r.Context(), member.PhotoPath, member.ProfilePictureURL)
	if url == nil {
		app.notFoundResponse(w, r, errors.New("no photo"))
		return
	}
	w.Header().Set("Cache-Control", photoRedirectCacheControl)
	http.Redirect(w, r, *url, http.StatusFound)
}

// loadDirectoryMember resolves the {userID} member as the caller sees them.
// Hidden members are only visible to organizers.
func (app *application) loadDirectoryMember(w http.ResponseWriter, r *http.Request, viewer *store.User) (*store.DirectoryMember, bool) {
	member, err := app.store.Directory.GetMember(r.Context(), viewer.ID, chi.URLParam(r, "userID"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return nil, false
		}
		app.internalServerError(w, r, err)
		return nil, false
	}
	if (member.Hidden || member.HiddenBySelf) && !isOrganizer(viewer) && member.UserID != viewer.ID {
		app.notFoundResponse(w, r, store.ErrNotFound)
		return nil, false
	}
	return member, true
}

// connectDirectoryHandler sends a connect request.
//
//	@Summary		Connect with a member
//	@Description	Asks a member to connect, with an optional note. If they had already asked, this connects you straight away. You need a photo and a display name, and at most 50 requests can wait on an answer.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			userID	path		string					true	"Member user ID"
//	@Param			request	body		DirectoryConnectPayload	true	"Optional note"
//	@Success		200		{object}	DirectoryMemberResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/connect [post]
func (app *application) connectDirectoryHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryConnectPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	targetID := chi.URLParam(r, "userID")
	if targetID == user.ID {
		app.badRequestResponse(w, r, errors.New("you can't connect with yourself"))
		return
	}

	me, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if me.Hidden {
		app.forbiddenResponse(w, r, errors.New("your directory card is hidden by an organizer"))
		return
	}
	if me.HiddenBySelf {
		app.forbiddenResponse(w, r, errors.New("show your card in the directory to send requests"))
		return
	}
	if me.DisplayName == nil || directoryPhotoURL(me) == nil {
		app.badRequestResponse(w, r, errors.New("add a photo and a display name before connecting"))
		return
	}
	target, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}

	outcome, err := app.store.Directory.Connect(r.Context(), user.ID, targetID, optionalText(req.Note), directoryMaxPendingRequests)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrDirectoryRequestLimit):
			writeJSONError(w, http.StatusConflict, fmt.Sprintf("you have %d requests waiting on an answer; withdraw some first", directoryMaxPendingRequests))
		case errors.Is(err, store.ErrConflict):
			app.conflictResponse(w, r, err)
		default:
			app.internalServerError(w, r, err)
		}
		return
	}

	name := directoryName(me)
	switch outcome {
	case store.ConnectCreated:
		app.notifyDirectoryMember(r.Context(), target, "New connect request",
			name+" wants to connect with you.", "?tab=requests")
	case store.ConnectAccepted:
		app.notifyDirectoryMember(r.Context(), target, "You're connected",
			"You and "+name+" are connected. Their contact info is on their card.", "?user="+user.ID)
	}

	app.writeDirectoryMember(w, r, user.ID, targetID)
}

func (app *application) writeDirectoryMember(w http.ResponseWriter, r *http.Request, viewerID, userID string) {
	member, err := app.store.Directory.GetMember(r.Context(), viewerID, userID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeDirectoryMemberResponse(w, r, member)
}

func (app *application) writeDirectoryMemberResponse(w http.ResponseWriter, r *http.Request, member *store.DirectoryMember) {
	if err := app.jsonResponse(w, http.StatusOK, newDirectoryMemberResponse(member)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// acceptDirectoryConnectionHandler accepts a request addressed to the caller.
//
//	@Summary		Accept a connect request
//	@Description	Accepts a pending request addressed to the caller and returns the requester, now with their Discord and contacts
//	@Tags			directory
//	@Produce		json
//	@Param			connectionID	path		string	true	"Connection ID"
//	@Success		200				{object}	DirectoryMemberResponse
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID}/accept [post]
func (app *application) acceptDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	requesterID, err := app.store.Directory.RespondToConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID, true)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	me, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	requester, err := app.store.Directory.GetMember(r.Context(), user.ID, requesterID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.notifyDirectoryMember(r.Context(), requester, "Request accepted",
		directoryName(me)+" accepted your connect request. Their contact info is on their card.", "?user="+user.ID)

	app.writeDirectoryMemberResponse(w, r, requester)
}

// declineDirectoryConnectionHandler declines a request addressed to the caller.
//
//	@Summary		Decline a connect request
//	@Description	Declines a pending request addressed to the caller. The requester isn't told and can't ask again.
//	@Tags			directory
//	@Param			connectionID	path	string	true	"Connection ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID}/decline [post]
func (app *application) declineDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if _, err := app.store.Directory.RespondToConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID, false); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// deleteDirectoryConnectionHandler withdraws a request or removes a connection.
//
//	@Summary		Withdraw or remove a connection
//	@Description	Withdraws a request the caller sent, or removes a connection, which hides both sides' contacts again
//	@Tags			directory
//	@Param			connectionID	path	string	true	"Connection ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID} [delete]
func (app *application) deleteDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if err := app.store.Directory.DeleteConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// setDirectoryHiddenHandler hides or restores a member's card.
//
//	@Summary		Hide a directory member (Admin)
//	@Description	Hides a hacker's or sponsor's card from the directory, or restores it. Organizer cards can't be hidden. A hidden member can still browse but can't send requests.
//	@Tags			directory
//	@Accept			json
//	@Param			userID	path	string					true	"Member user ID"
//	@Param			hidden	body	DirectoryHiddenPayload	true	"Hidden flag"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/hidden [put]
func (app *application) setDirectoryHiddenHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryHiddenPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	member, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}
	if member.Role == store.DirectoryRoleOrganizer {
		app.forbiddenResponse(w, r, errors.New("organizer cards can't be hidden"))
		return
	}
	if err := app.store.Directory.SetHidden(r.Context(), member.UserID, req.Hidden); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// directoryURL is the directory page in the recipient's own portal, plus a
// query such as "?tab=requests". Sponsors have their own portal; hackers and
// organizers use the hacker one.
func directoryURL(recipient *store.DirectoryMember, query string) string {
	if recipient.Role == store.DirectoryRoleSponsor {
		return "/sponsor/directory" + query
	}
	return "/app/directory" + query
}

// notifyDirectoryMember puts a notification in a member's feed and pushes it
// to their devices, whatever their role: a sponsor or organizer who sent a
// request wants to hear it was accepted as much as a hacker does. Both are
// best effort: the connection itself already happened.
func (app *application) notifyDirectoryMember(ctx context.Context, recipient *store.DirectoryMember, title, body, query string) {
	url := directoryURL(recipient, query)
	userID := recipient.UserID
	n := &store.UserNotification{UserID: userID, Title: title, Body: body, URL: &url}
	if err := app.store.UserNotifications.Create(ctx, n); err != nil {
		app.logger.Warnw("failed to record directory notification", "user_id", userID, "error", err)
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
		ctx, cancel := context.WithTimeout(context.Background(), directoryPushTimeout)
		defer cancel()
		payload := pushPayload{ID: "directory-" + n.ID, Title: title, Body: body, URL: &url}
		if _, err := app.sendPushToSubscriptions(ctx, subs, payload, app.webpushOptions(directoryPushTTL)); err != nil {
			app.logger.Warnw("directory push failed", "user_id", userID, "error", err)
		}
	}()
}
