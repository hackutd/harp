package main

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// A fact is meant to be a sentence or two, so 1000 characters is plenty.
type ChatFactPayload struct {
	Text         string `json:"text" validate:"required,max=1000"`
	DisplayOrder int    `json:"display_order" validate:"min=0"`
}

type ChatFactListResponse struct {
	Facts []store.ChatFact `json:"facts"`
}

// Every question is a paid model call, so the budget tops out at 100. Either
// field may be sent alone.
type ChatSettingsPayload struct {
	Enabled         *bool `json:"enabled"`
	RequestsPerHour *int  `json:"requests_per_hour" validate:"omitempty,min=0,max=100"`
}

type ChatSettingsResponse struct {
	// Enabled is the super admin's on/off switch for the assistant.
	Enabled bool `json:"enabled"`
	// RequestsPerHour is each user's hourly question budget; 0 also turns
	// the assistant off.
	RequestsPerHour int `json:"requests_per_hour"`
	// Configured is whether the server has a Gemini API key and model, without
	// which the assistant stays off whatever the settings.
	Configured bool `json:"configured"`
}

// getChatSettingsHandler returns the hacker chat assistant's settings.
//
//	@Summary		Get chat assistant settings (Super Admin)
//	@Description	Returns the assistant's on/off switch, each user's hourly question budget (0 also means off) and whether the server has a Gemini API key and model configured
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatSettingsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/settings [get]
func (app *application) getChatSettingsHandler(w http.ResponseWriter, r *http.Request) {
	app.writeChatSettings(w, r)
}

// updateChatSettingsHandler turns the assistant on or off and sets its
// hourly budget.
//
//	@Summary		Update chat assistant settings (Super Admin)
//	@Description	Turns the hacker assistant on or off, and sets how many questions each user may ask per hour, from 0 (off) to 100. Send either field alone. Takes up to 10 seconds to reach every server instance.
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			settings	body		ChatSettingsPayload	true	"On/off switch and hourly question budget"
//	@Success		200			{object}	ChatSettingsResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/settings [put]
func (app *application) updateChatSettingsHandler(w http.ResponseWriter, r *http.Request) {
	var payload ChatSettingsPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if payload.Enabled == nil && payload.RequestsPerHour == nil {
		app.badRequestResponse(w, r, errors.New("send enabled, requests_per_hour or both"))
		return
	}

	if payload.Enabled != nil {
		if err := app.store.Settings.SetChatEnabled(r.Context(), *payload.Enabled); err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}
	if payload.RequestsPerHour != nil {
		if err := app.store.Settings.SetChatRequestsPerHour(r.Context(), *payload.RequestsPerHour); err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}

	app.writeChatSettings(w, r)
}

func (app *application) writeChatSettings(w http.ResponseWriter, r *http.Request) {
	enabled, err := app.store.Settings.GetChatEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	count, err := app.store.Settings.GetChatRequestsPerHour(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ChatSettingsResponse{
		Enabled:         enabled,
		RequestsPerHour: count,
		Configured:      app.config.chat.configured(),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listChatFactsHandler returns the assistant's knowledge base.
//
//	@Summary		List chat assistant facts (Super Admin)
//	@Description	Returns the facts the hacker chat assistant answers from, ordered by display order
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatFactListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/facts [get]
func (app *application) listChatFactsHandler(w http.ResponseWriter, r *http.Request) {
	facts, err := app.store.ChatFacts.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ChatFactListResponse{Facts: facts}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createChatFactHandler adds a fact to the assistant's knowledge base.
//
//	@Summary		Create chat assistant fact (Super Admin)
//	@Description	Adds a fact the hacker chat assistant answers from, at most 1000 characters
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			fact	body		ChatFactPayload	true	"Fact to add"
//	@Success		201		{object}	store.ChatFact
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/facts [post]
func (app *application) createChatFactHandler(w http.ResponseWriter, r *http.Request) {
	payload, ok := app.readChatFactPayload(w, r)
	if !ok {
		return
	}

	fact := &store.ChatFact{Text: payload.Text, DisplayOrder: payload.DisplayOrder}
	if err := app.store.ChatFacts.Create(r.Context(), fact); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, fact); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateChatFactHandler edits a fact in the assistant's knowledge base.
//
//	@Summary		Update chat assistant fact (Super Admin)
//	@Description	Updates a fact the hacker chat assistant answers from
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			factID	path		string			true	"Fact ID"
//	@Param			fact	body		ChatFactPayload	true	"Fact updates"
//	@Success		200		{object}	store.ChatFact
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/facts/{factID} [put]
func (app *application) updateChatFactHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "factID")
	if Validate.Var(id, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid fact ID"))
		return
	}

	payload, ok := app.readChatFactPayload(w, r)
	if !ok {
		return
	}

	fact := &store.ChatFact{ID: id, Text: payload.Text, DisplayOrder: payload.DisplayOrder}
	if err := app.store.ChatFacts.Update(r.Context(), fact); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("fact not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, fact); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteChatFactHandler removes a fact from the assistant's knowledge base.
//
//	@Summary		Delete chat assistant fact (Super Admin)
//	@Description	Deletes a fact the hacker chat assistant answers from
//	@Tags			superadmin/chat
//	@Param			factID	path	string	true	"Fact ID"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/facts/{factID} [delete]
func (app *application) deleteChatFactHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "factID")
	if Validate.Var(id, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid fact ID"))
		return
	}

	if err := app.store.ChatFacts.Delete(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("fact not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// readChatFactPayload decodes and validates a fact, trimming its text first
// so a fact of only whitespace is refused.
func (app *application) readChatFactPayload(w http.ResponseWriter, r *http.Request) (ChatFactPayload, bool) {
	var payload ChatFactPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return payload, false
	}
	payload.Text = strings.TrimSpace(payload.Text)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return payload, false
	}
	return payload, true
}

// chatMaxStarters is how many starter questions the chat shows beside the
// built-in schedule one.
const chatMaxStarters = 2

// A starter's question has to fit on a chip; its answer reads as one reply.
type ChatStarterPayload struct {
	Question     string `json:"question" validate:"required,max=120"`
	Answer       string `json:"answer" validate:"required,max=2000"`
	DisplayOrder int    `json:"display_order" validate:"min=0"`
}

type ChatStarterListResponse struct {
	Starters []store.ChatStarter `json:"starters"`
}

type ChatBlockListResponse struct {
	Blocks []store.ChatBlock `json:"blocks"`
}

// listChatStartersHandler returns the chat's starter questions.
//
//	@Summary		List chat starter questions (Super Admin)
//	@Description	Returns the starter questions shown when the hacker chat opens, with their fixed answers, ordered by display order
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatStarterListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/starters [get]
func (app *application) listChatStartersHandler(w http.ResponseWriter, r *http.Request) {
	starters, err := app.store.ChatStarters.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ChatStarterListResponse{Starters: starters}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createChatStarterHandler adds a starter question.
//
//	@Summary		Create chat starter question (Super Admin)
//	@Description	Adds a starter question with its fixed answer, shown when the hacker chat opens. Clicking it answers without calling the model or spending the hourly budget. At most 2; a third is refused with 409.
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			starter	body		ChatStarterPayload	true	"Starter to add"
//	@Success		201		{object}	store.ChatStarter
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/starters [post]
func (app *application) createChatStarterHandler(w http.ResponseWriter, r *http.Request) {
	payload, ok := app.readChatStarterPayload(w, r)
	if !ok {
		return
	}

	starter := &store.ChatStarter{
		Question:     payload.Question,
		Answer:       payload.Answer,
		DisplayOrder: payload.DisplayOrder,
	}
	if err := app.store.ChatStarters.Create(r.Context(), starter, chatMaxStarters); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, fmt.Errorf("there can be at most %d starter questions", chatMaxStarters))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, starter); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateChatStarterHandler edits a starter question.
//
//	@Summary		Update chat starter question (Super Admin)
//	@Description	Updates a starter question and its fixed answer
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			starterID	path		string				true	"Starter ID"
//	@Param			starter		body		ChatStarterPayload	true	"Starter updates"
//	@Success		200			{object}	store.ChatStarter
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/starters/{starterID} [put]
func (app *application) updateChatStarterHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "starterID")
	if Validate.Var(id, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid starter ID"))
		return
	}

	payload, ok := app.readChatStarterPayload(w, r)
	if !ok {
		return
	}

	starter := &store.ChatStarter{
		ID:           id,
		Question:     payload.Question,
		Answer:       payload.Answer,
		DisplayOrder: payload.DisplayOrder,
	}
	if err := app.store.ChatStarters.Update(r.Context(), starter); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("starter not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, starter); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteChatStarterHandler removes a starter question.
//
//	@Summary		Delete chat starter question (Super Admin)
//	@Description	Deletes a starter question
//	@Tags			superadmin/chat
//	@Param			starterID	path	string	true	"Starter ID"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/starters/{starterID} [delete]
func (app *application) deleteChatStarterHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "starterID")
	if Validate.Var(id, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid starter ID"))
		return
	}

	if err := app.store.ChatStarters.Delete(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("starter not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// listChatBlocksHandler returns the accounts currently blocked from the chat.
//
//	@Summary		List chat blocks (Super Admin)
//	@Description	Returns the accounts barred from the hacker assistant for a prompt-injection attempt and not yet released, with the matched phrase and the question, latest to lift first
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatBlockListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/blocks [get]
func (app *application) listChatBlocksHandler(w http.ResponseWriter, r *http.Request) {
	blocks, err := app.store.ChatBlocks.ListActive(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ChatBlockListResponse{Blocks: blocks}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteChatBlockHandler lifts an account's chat block early.
//
//	@Summary		Lift a chat block (Super Admin)
//	@Description	Lets the account use the hacker assistant again before its 12 hours are up
//	@Tags			superadmin/chat
//	@Param			userID	path	string	true	"Blocked user's ID"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/blocks/{userID} [delete]
func (app *application) deleteChatBlockHandler(w http.ResponseWriter, r *http.Request) {
	userID := chi.URLParam(r, "userID")
	if Validate.Var(userID, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid user ID"))
		return
	}

	if err := app.store.ChatBlocks.Unblock(r.Context(), userID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("no active block for this user"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// readChatStarterPayload decodes and validates a starter, trimming both
// fields first so blank ones are refused.
func (app *application) readChatStarterPayload(w http.ResponseWriter, r *http.Request) (ChatStarterPayload, bool) {
	var payload ChatStarterPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return payload, false
	}
	payload.Question = strings.TrimSpace(payload.Question)
	payload.Answer = strings.TrimSpace(payload.Answer)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return payload, false
	}
	return payload, true
}
