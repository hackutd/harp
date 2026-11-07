package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

type HardwareItemPayload struct {
	Name        string `json:"name" validate:"required,max=120"`
	Category    string `json:"category" validate:"max=60"`
	Description string `json:"description" validate:"max=160"`
	PartNumber  string `json:"part_number" validate:"max=80"`
	Quantity    int    `json:"quantity" validate:"min=0,max=10000"`
	Consumable  bool   `json:"consumable"`
	Hidden      bool   `json:"hidden"`
	// RequiresTeamLicenses lends the item only against every teammate's
	// driver's license.
	RequiresTeamLicenses bool `json:"requires_team_licenses"`
}

func (p HardwareItemPayload) item() store.HardwareItem {
	return store.HardwareItem{
		Name:        strings.TrimSpace(p.Name),
		Category:    strings.TrimSpace(p.Category),
		Description: strings.TrimSpace(p.Description),
		PartNumber:  strings.TrimSpace(p.PartNumber),
		Quantity:    p.Quantity,
		Consumable:  p.Consumable,
		Hidden:      p.Hidden,

		RequiresTeamLicenses: p.RequiresTeamLicenses,
	}
}

type HardwareItemsResponse struct {
	Items []HardwareItemView `json:"items"`
}

type HardwareItemResponse struct {
	Item HardwareItemView `json:"item"`
}

// listHardwareItemsAdminHandler returns the whole inventory with its counts.
//
//	@Summary		List hardware inventory (Admin)
//	@Description	Every item, hidden ones included, with how many are held for pickup, out, given away (consumables), missing (not returned on a closed request) and available.
//	@Tags			admin/hardware
//	@Produce		json
//	@Success		200	{object}	HardwareItemsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/items [get]
func (app *application) listHardwareItemsAdminHandler(w http.ResponseWriter, r *http.Request) {
	items, err := app.store.Hardware.ListItems(r.Context(), true)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, HardwareItemsResponse{Items: hardwareItemViews(items)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// respondHardwareItem answers with id's current state, counts included.
func (app *application) respondHardwareItem(w http.ResponseWriter, r *http.Request, status int, id string) {
	items, err := app.store.Hardware.ListItems(r.Context(), true)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	for _, i := range items {
		if i.ID == id {
			if err := app.jsonResponse(w, status, HardwareItemResponse{Item: hardwareItemView(i)}); err != nil {
				app.internalServerError(w, r, err)
			}
			return
		}
	}
	app.notFoundResponse(w, r, errors.New("hardware item not found"))
}

// createHardwareItemHandler adds an item to the inventory.
//
//	@Summary	Add a hardware item (Admin)
//	@Tags		admin/hardware
//	@Accept		json
//	@Produce	json
//	@Param		item	body		HardwareItemPayload	true	"Item"
//	@Success	201		{object}	HardwareItemResponse
//	@Failure	400		{object}	object{error=string}
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/admin/hardware/items [post]
func (app *application) createHardwareItemHandler(w http.ResponseWriter, r *http.Request) {
	var payload HardwareItemPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	item := payload.item()
	payload.Name = item.Name
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Hardware.CreateItem(r.Context(), &item); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusCreated, HardwareItemResponse{Item: hardwareItemView(item)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateHardwareItemHandler edits an item. Lowering the quantity below what
// is held and out is allowed; the item then shows none available.
//
//	@Summary	Update a hardware item (Admin)
//	@Tags		admin/hardware
//	@Accept		json
//	@Produce	json
//	@Param		itemID	path		string				true	"Item ID"
//	@Param		item	body		HardwareItemPayload	true	"Item"
//	@Success	200		{object}	HardwareItemResponse
//	@Failure	400		{object}	object{error=string}
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	404		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/admin/hardware/items/{itemID} [put]
func (app *application) updateHardwareItemHandler(w http.ResponseWriter, r *http.Request) {
	var payload HardwareItemPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	item := payload.item()
	payload.Name = item.Name
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	item.ID = chi.URLParam(r, "itemID")
	if err := app.store.Hardware.UpdateItem(r.Context(), &item); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	app.respondHardwareItem(w, r, http.StatusOK, item.ID)
}

// deleteHardwareItemHandler removes an item no open request names.
//
//	@Summary		Delete a hardware item (Admin)
//	@Description	Also removes it from closed requests, deleting any left empty. 409 while a pending, approved or checked-out request names it.
//	@Tags			admin/hardware
//	@Param			itemID	path	string	true	"Item ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/items/{itemID} [delete]
func (app *application) deleteHardwareItemHandler(w http.ResponseWriter, r *http.Request) {
	err := app.store.Hardware.DeleteItem(r.Context(), chi.URLParam(r, "itemID"))
	switch {
	case errors.Is(err, store.ErrConflict):
		app.conflictResponse(w, r, errors.New("this item is on a request that isn't closed yet; close it first or hide the item"))
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, err)
	case err != nil:
		app.internalServerError(w, r, err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// uploadHardwarePhotoHandler sets an item's photo.
//
//	@Summary		Upload a hardware item photo (Admin)
//	@Description	Base64 PNG, JPEG, WebP or GIF up to 1 MB, as for sponsor logos.
//	@Tags			admin/hardware
//	@Accept			json
//	@Produce		json
//	@Param			itemID	path		string				true	"Item ID"
//	@Param			photo	body		LogoUploadPayload	true	"Photo"
//	@Success		200		{object}	HardwareItemResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/items/{itemID}/photo [put]
func (app *application) uploadHardwarePhotoHandler(w http.ResponseWriter, r *http.Request) {
	var payload LogoUploadPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if !allowedLogoContentTypes[payload.ContentType] {
		app.badRequestResponse(w, r, fmt.Errorf("unsupported content type: %s", payload.ContentType))
		return
	}
	decoded, err := base64.StdEncoding.DecodeString(payload.LogoData)
	if err != nil {
		app.badRequestResponse(w, r, errors.New("invalid base64 data"))
		return
	}
	if len(decoded) > maxLogoBytes {
		app.badRequestResponse(w, r, fmt.Errorf("photo exceeds maximum size of %d bytes", maxLogoBytes))
		return
	}
	app.setHardwarePhoto(w, r, payload.LogoData, payload.ContentType)
}

// deleteHardwarePhotoHandler removes an item's photo.
//
//	@Summary	Remove a hardware item photo (Admin)
//	@Tags		admin/hardware
//	@Produce	json
//	@Param		itemID	path		string	true	"Item ID"
//	@Success	200		{object}	HardwareItemResponse
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	404		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/admin/hardware/items/{itemID}/photo [delete]
func (app *application) deleteHardwarePhotoHandler(w http.ResponseWriter, r *http.Request) {
	app.setHardwarePhoto(w, r, "", "")
}

func (app *application) setHardwarePhoto(w http.ResponseWriter, r *http.Request, data, contentType string) {
	id := chi.URLParam(r, "itemID")
	if err := app.store.Hardware.UpdatePhoto(r.Context(), id, data, contentType); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	app.respondHardwareItem(w, r, http.StatusOK, id)
}

type HardwareRequestListResponse struct {
	Requests     []HardwareRequestView          `json:"requests"`
	Counts       store.HardwareRequestCounts    `json:"counts"`
	Schema       []store.ApplicationSchemaField `json:"schema"`
	RequestsOpen bool                           `json:"requests_open"`
}

// listHardwareRequestsHandler returns one tab of the request queue.
//
//	@Summary		List hardware requests (Admin)
//	@Description	One tab of requests with their teams and items, the count in every tab, and the request form (to label answers). Open tabs read oldest first; closed and all newest first.
//	@Tags			admin/hardware
//	@Produce		json
//	@Param			status	query		string	false	"Tab (default pending)"	Enums(all, pending, held, expired, out, closed)
//	@Param			q		query		string	false	"Team member name or email"
//	@Success		200		{object}	HardwareRequestListResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/requests [get]
func (app *application) listHardwareRequestsHandler(w http.ResponseWriter, r *http.Request) {
	filter := r.URL.Query().Get("status")
	if filter == "" {
		filter = store.HardwareFilterPending
	}
	if !store.ValidHardwareFilter(filter) {
		app.badRequestResponse(w, r, fmt.Errorf("unknown status %q", filter))
		return
	}

	requests, err := app.store.Hardware.List(r.Context(), filter, r.URL.Query().Get("q"))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	counts, err := app.store.Hardware.Counts(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, err := app.store.Settings.GetHardwareRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	open, err := app.store.Settings.GetHardwareRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, HardwareRequestListResponse{
		Requests:     app.hardwareRequestViews(r.Context(), requests, true),
		Counts:       counts,
		Schema:       schema,
		RequestsOpen: open,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

func (app *application) respondHardwareRequest(w http.ResponseWriter, r *http.Request, req *store.HardwareRequest) {
	if err := app.jsonResponse(w, http.StatusOK, HardwareRequestResponse{
		Request: app.hardwareRequestView(r.Context(), *req, true),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type ApproveHardwareRequestPayload struct {
	Items []HardwareLinePayload `json:"items" validate:"required,min=1,max=50,dive"`
	Note  string                `json:"note" validate:"max=500"`
	// UTCOffsetMinutes is the organizer's offset from UTC (-300 for CDT), so
	// the pickup time in the email reads in the venue's local time.
	UTCOffsetMinutes int `json:"utc_offset_minutes" validate:"min=-840,max=840"`
}

// approveHardwareRequestHandler holds hardware for a team for an hour.
//
//	@Summary		Approve a hardware request (Admin)
//	@Description	Holds the given quantities of the requested items for one hour and tells every teammate by notification and email. Also re-approves an approved request, restarting a lapsed hold; changing a hold that is still live only sends a notification, not another email. 409 when an item no longer has enough free.
//	@Tags			admin/hardware
//	@Accept			json
//	@Produce		json
//	@Param			requestID	path		string							true	"Request ID"
//	@Param			approval	body		ApproveHardwareRequestPayload	true	"Approved quantities"
//	@Success		200			{object}	HardwareRequestResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/requests/{requestID}/approve [post]
func (app *application) approveHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	var payload ApproveHardwareRequestPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	lines := hardwareLines(payload.Items)
	if len(lines) == 0 {
		app.badRequestResponse(w, r, errors.New("approve at least one item, or reject the request"))
		return
	}

	approved, changedLiveHold, err := app.store.Hardware.Approve(r.Context(), chi.URLParam(r, "requestID"), admin.ID, lines,
		strings.TrimSpace(payload.Note))
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	if changedLiveHold {
		app.notifyHardwareHoldChanged(r.Context(), approved, payload.UTCOffsetMinutes)
	} else {
		app.notifyHardwareDecision(r.Context(), approved, true, payload.UTCOffsetMinutes)
	}
	app.respondHardwareRequest(w, r, approved)
}

type RejectHardwareRequestPayload struct {
	Note string `json:"note" validate:"max=500"`
}

// rejectHardwareRequestHandler turns down a request or releases a hold.
//
//	@Summary		Reject a hardware request (Admin)
//	@Description	Turns down a pending request, or releases an approved hold, and tells every teammate by notification and email.
//	@Tags			admin/hardware
//	@Accept			json
//	@Produce		json
//	@Param			requestID	path		string							true	"Request ID"
//	@Param			rejection	body		RejectHardwareRequestPayload	true	"Note to the team"
//	@Success		200			{object}	HardwareRequestResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/requests/{requestID}/reject [post]
func (app *application) rejectHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	var payload RejectHardwareRequestPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	rejected, err := app.store.Hardware.Reject(r.Context(), chi.URLParam(r, "requestID"), admin.ID,
		strings.TrimSpace(payload.Note))
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	app.notifyHardwareDecision(r.Context(), rejected, false, 0)
	app.respondHardwareRequest(w, r, rejected)
}

type CheckoutHardwareRequestPayload struct {
	// Items is what actually leaves the desk.
	Items []HardwareLinePayload `json:"items" validate:"required,min=1,max=50,dive"`
	// LicenseCollected and LicenseUserID are the usual single license, not
	// needed when TeamLicenses is sent.
	LicenseCollected bool   `json:"license_collected"`
	LicenseUserID    string `json:"license_user_id" validate:"omitempty,uuid"`
	LicenseSlot      string `json:"license_slot" validate:"max=40"`
	// TeamLicenses is every teammate's license, for hardware that needs them all.
	TeamLicenses []HardwareLicensePayload `json:"team_licenses" validate:"max=20,dive"`
	Notes        string                   `json:"notes" validate:"max=1000"`
}

type HardwareLicensePayload struct {
	UserID string `json:"user_id" validate:"required,uuid"`
	Slot   string `json:"slot" validate:"max=40"`
}

// checkoutHardwareRequestHandler records a team picking up its hardware.
//
//	@Summary		Check out a hardware request (Admin)
//	@Description	Records what left the desk, which may differ from the approval, against a teammate's driver's license. Items that require the whole team's licenses need team_licenses with one per member on the request. Refused without the licenses. Works on a lapsed hold while the stock is still there.
//	@Tags			admin/hardware
//	@Accept			json
//	@Produce		json
//	@Param			requestID	path		string							true	"Request ID"
//	@Param			checkout	body		CheckoutHardwareRequestPayload	true	"Checkout"
//	@Success		200			{object}	HardwareRequestResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/requests/{requestID}/checkout [post]
func (app *application) checkoutHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	var payload CheckoutHardwareRequestPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if len(payload.TeamLicenses) == 0 && (!payload.LicenseCollected || payload.LicenseUserID == "") {
		app.badRequestResponse(w, r, errors.New("collect a driver's license before handing hardware over"))
		return
	}
	var teamLicenses []store.HardwareLicense
	for _, l := range payload.TeamLicenses {
		teamLicenses = append(teamLicenses, store.HardwareLicense{UserID: l.UserID, Slot: strings.TrimSpace(l.Slot)})
	}
	lines := hardwareLines(payload.Items)
	if len(lines) == 0 {
		app.badRequestResponse(w, r, errors.New("hand over at least one item"))
		return
	}

	out, err := app.store.Hardware.Checkout(r.Context(), chi.URLParam(r, "requestID"), admin.ID, store.HardwareCheckout{
		Lines:         lines,
		LicenseUserID: payload.LicenseUserID,
		LicenseSlot:   strings.TrimSpace(payload.LicenseSlot),
		TeamLicenses:  teamLicenses,
		Notes:         strings.TrimSpace(payload.Notes),
	})
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	app.respondHardwareRequest(w, r, out)
}

type ReturnHardwareRequestPayload struct {
	// Items are units brought back this time.
	Items           []HardwareLinePayload `json:"items" validate:"max=50,dive"`
	LicenseReturned bool                  `json:"license_returned"`
	// TeamLicensesReturned are teammates whose own license was handed back.
	TeamLicensesReturned []string `json:"team_licenses_returned" validate:"max=20,dive,uuid"`
	// Close ends the request; lent units still out then count as missing.
	Close bool   `json:"close"`
	Notes string `json:"notes" validate:"max=1000"`
}

// returnHardwareRequestHandler records hardware coming back.
//
//	@Summary		Return hardware (Admin)
//	@Description	Adds units brought back, can be called more than once. Ticking license_returned records the license handed back; close ends the request, and lent units still out then count as missing.
//	@Tags			admin/hardware
//	@Accept			json
//	@Produce		json
//	@Param			requestID	path		string							true	"Request ID"
//	@Param			return		body		ReturnHardwareRequestPayload	true	"Return"
//	@Success		200			{object}	HardwareRequestResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/hardware/requests/{requestID}/return [post]
func (app *application) returnHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	var payload ReturnHardwareRequestPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	returned, err := app.store.Hardware.Return(r.Context(), chi.URLParam(r, "requestID"), store.HardwareReturn{
		Lines:           hardwareLines(payload.Items),
		LicenseReturned: payload.LicenseReturned,

		TeamLicensesReturned: payload.TeamLicensesReturned,
		Close:                payload.Close,
		Notes:                strings.TrimSpace(payload.Notes),
	})
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	app.respondHardwareRequest(w, r, returned)
}

type HardwareRequestSchemaPayload struct {
	Fields []store.ApplicationSchemaField `json:"fields" validate:"required,dive"`
}

// getHardwareRequestSchema returns the hardware request form's questions.
//
//	@Summary		Get hardware request schema (Super Admin)
//	@Description	The questions on the hardware request form. The item list and team emails are fixed parts of the form, not fields here.
//	@Tags			superadmin/settings
//	@Produce		json
//	@Success		200	{object}	HardwareRequestSchemaPayload
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/hardware-request-schema [get]
func (app *application) getHardwareRequestSchema(w http.ResponseWriter, r *http.Request) {
	fields, err := app.store.Settings.GetHardwareRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, HardwareRequestSchemaPayload{Fields: fields}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateHardwareRequestSchema replaces the hardware request form's questions.
//
//	@Summary	Update hardware request schema (Super Admin)
//	@Tags		superadmin/settings
//	@Accept		json
//	@Produce	json
//	@Param		fields	body		HardwareRequestSchemaPayload	true	"Schema fields to set"
//	@Success	200		{object}	HardwareRequestSchemaPayload
//	@Failure	400		{object}	object{error=string}
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/hardware-request-schema [put]
func (app *application) updateHardwareRequestSchema(w http.ResponseWriter, r *http.Request) {
	var req HardwareRequestSchemaPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if _, err := validateSchemaFields(nil, req.Fields); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Settings.UpdateHardwareRequestSchema(r.Context(), req.Fields); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

type HardwareRequestsEnabledPayload struct {
	Enabled bool `json:"enabled"`
}

// getHardwareRequestsEnabled returns whether hardware requests are open.
//
//	@Summary	Get hardware requests enabled (Super Admin)
//	@Tags		superadmin/settings
//	@Produce	json
//	@Success	200	{object}	HardwareRequestsEnabledPayload
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/hardware-requests-enabled [get]
func (app *application) getHardwareRequestsEnabled(w http.ResponseWriter, r *http.Request) {
	enabled, err := app.store.Settings.GetHardwareRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, HardwareRequestsEnabledPayload{Enabled: enabled}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setHardwareRequestsEnabled opens or closes hardware requests.
//
//	@Summary		Set hardware requests enabled (Super Admin)
//	@Description	Opens or closes hardware requests for checked-in hackers. Closed by default.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			payload	body		HardwareRequestsEnabledPayload	true	"Open or close requests"
//	@Success		200		{object}	HardwareRequestsEnabledPayload
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/hardware-requests-enabled [put]
func (app *application) setHardwareRequestsEnabled(w http.ResponseWriter, r *http.Request) {
	var req HardwareRequestsEnabledPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Settings.SetHardwareRequestsEnabled(r.Context(), req.Enabled); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}
