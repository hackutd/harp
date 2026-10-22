package main

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// The color keys must match the palette in the portal's schedule-colors.ts.
type ScheduleTagPayload struct {
	Name  string `json:"name" validate:"required,max=50"`
	Color string `json:"color" validate:"required,oneof=red orange yellow green mint sky blue lavender purple pink brown gray"`
}

type ScheduleTagListResponse struct {
	Tags []store.ScheduleTag `json:"tags"`
}

type ScheduleTagResponse struct {
	Tag store.ScheduleTag `json:"tag"`
}

func (app *application) readScheduleTagPayload(w http.ResponseWriter, r *http.Request) (*ScheduleTagPayload, bool) {
	var payload ScheduleTagPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return nil, false
	}
	payload.Name = strings.TrimSpace(payload.Name)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return nil, false
	}
	return &payload, true
}

// listScheduleTagsHandler returns every schedule tag with its color
//
//	@Summary		List schedule tags
//	@Description	Returns the schedule tags in menu order, each with a color key from the portal's preset palette. Any signed-in role.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	ScheduleTagListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/schedule/tags [get]
func (app *application) listScheduleTagsHandler(w http.ResponseWriter, r *http.Request) {
	tags, err := app.store.ScheduleTags.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScheduleTagListResponse{Tags: tags}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createScheduleTagHandler creates a schedule tag (Admin)
//
//	@Summary		Create schedule tag (Admin)
//	@Description	Adds a tag after the existing ones. Names are unique regardless of case.
//	@Tags			admin/schedule
//	@Accept			json
//	@Produce		json
//	@Param			tag	body		ScheduleTagPayload	true	"Tag to create"
//	@Success		201	{object}	ScheduleTagResponse
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/schedule/tags [post]
func (app *application) createScheduleTagHandler(w http.ResponseWriter, r *http.Request) {
	payload, ok := app.readScheduleTagPayload(w, r)
	if !ok {
		return
	}

	tag := &store.ScheduleTag{Name: payload.Name, Color: payload.Color}
	if err := app.store.ScheduleTags.Create(r.Context(), tag); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, errors.New("a tag with that name already exists"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, ScheduleTagResponse{Tag: *tag}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateScheduleTagHandler renames or recolors a schedule tag (Admin)
//
//	@Summary		Update schedule tag (Admin)
//	@Description	Renames or recolors a tag. A rename is applied to every event that uses the tag.
//	@Tags			admin/schedule
//	@Accept			json
//	@Produce		json
//	@Param			tagID	path		string				true	"Tag ID"
//	@Param			tag		body		ScheduleTagPayload	true	"New name and color"
//	@Success		200		{object}	ScheduleTagResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/schedule/tags/{tagID} [put]
func (app *application) updateScheduleTagHandler(w http.ResponseWriter, r *http.Request) {
	tagID := chi.URLParam(r, "tagID")

	payload, ok := app.readScheduleTagPayload(w, r)
	if !ok {
		return
	}

	tag := &store.ScheduleTag{ID: tagID, Name: payload.Name, Color: payload.Color}
	if err := app.store.ScheduleTags.Update(r.Context(), tag); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			app.notFoundResponse(w, r, err)
		case errors.Is(err, store.ErrConflict):
			app.conflictResponse(w, r, errors.New("a tag with that name already exists"))
		default:
			app.internalServerError(w, r, err)
		}
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ScheduleTagResponse{Tag: *tag}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteScheduleTagHandler deletes a schedule tag (Admin)
//
//	@Summary		Delete schedule tag (Admin)
//	@Description	Deletes a tag and removes it from every event that used it.
//	@Tags			admin/schedule
//	@Param			tagID	path	string	true	"Tag ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/schedule/tags/{tagID} [delete]
func (app *application) deleteScheduleTagHandler(w http.ResponseWriter, r *http.Request) {
	tagID := chi.URLParam(r, "tagID")

	if err := app.store.ScheduleTags.Delete(r.Context(), tagID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
