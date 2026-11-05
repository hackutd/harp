package main

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

type PrintJobListResponse struct {
	Jobs   []PrintJobView       `json:"jobs"`
	Counts store.PrintJobCounts `json:"counts"`
	// Printing is every job on a printer, whatever the tab, for the board.
	Printing     []PrintJobView                 `json:"printing"`
	Printers     []store.Printer                `json:"printers"`
	Schema       []store.ApplicationSchemaField `json:"schema"`
	RequestsOpen bool                           `json:"requests_open"`
	Bed          store.PrintBedSize             `json:"bed"`
}

// listPrintJobsHandler returns the print desk: one tab of the queue, the
// printers and what each is running.
//
//	@Summary		List 3D print jobs (Admin)
//	@Description	One tab of print jobs, optionally searched by file name or a teammate's name or email, with every tab's count, the printers and the jobs on them, the print form and the bed size. Open tabs read oldest first, as a queue.
//	@Tags			admin/prints
//	@Produce		json
//	@Param			status	query		string	false	"Tab: review (default), changes, queue, printing, ready, done or all"
//	@Param			q		query		string	false	"Search"
//	@Success		200		{object}	PrintJobListResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/prints [get]
func (app *application) listPrintJobsHandler(w http.ResponseWriter, r *http.Request) {
	filter := r.URL.Query().Get("status")
	if filter == "" {
		filter = store.PrintFilterReview
	}
	if !store.ValidPrintFilter(filter) {
		app.badRequestResponse(w, r, fmt.Errorf("unknown status %q", filter))
		return
	}

	jobs, err := app.store.Prints.List(r.Context(), filter, r.URL.Query().Get("q"))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	printing, err := app.store.Prints.List(r.Context(), store.PrintFilterPrinting, "")
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	counts, err := app.store.Prints.Counts(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	printers, err := app.store.Prints.ListPrinters(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, err := app.store.Settings.GetPrintRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	open, err := app.store.Settings.GetPrintRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	bed, err := app.store.Settings.GetPrintBedSize(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, PrintJobListResponse{
		Jobs:         app.printJobViews(r.Context(), jobs, true),
		Counts:       counts,
		Printing:     app.printJobViews(r.Context(), printing, true),
		Printers:     printers,
		Schema:       schema,
		RequestsOpen: open,
		Bed:          bed,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type PrintActionPayload struct {
	// Message is the desk's word to the team: required to ask for changes,
	// optional on reject and retry.
	Message    string `json:"message" validate:"max=1000"`
	PrinterID  string `json:"printer_id" validate:"omitempty,uuid"`
	EstMinutes int    `json:"est_minutes" validate:"min=0,max=2880"`
	// UTCOffsetMinutes is the organizer's offset from UTC (-300 for CDT), so
	// the finish time in the notification reads in the venue's local time.
	UTCOffsetMinutes int `json:"utc_offset_minutes" validate:"min=-840,max=840"`
}

// printActionHandler moves a print through the desk.
//
//	@Summary		Act on a 3D print (Admin)
//	@Description	approve (pending → queued), changes (pending, queued or printing → the team re-uploads; needs message), reject (pending, needs changes or queued), start (queued → printing; needs printer_id and est_minutes, and the printer idle and online), retry (a failed print back to queued, keeping its place), done (printing → ready for pickup), pickup (ready → picked up). The team is notified of every step but pickup; changes, reject and done also email. 409 when the job or printer moved on first.
//	@Tags			admin/prints
//	@Accept			json
//	@Produce		json
//	@Param			jobID	path		string				true	"Print job ID"
//	@Param			action	path		string				true	"approve, changes, reject, start, retry, done or pickup"
//	@Param			payload	body		PrintActionPayload	true	"What the action needs"
//	@Success		200		{object}	PrintJobResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/prints/{jobID}/{action} [post]
func (app *application) printActionHandler(w http.ResponseWriter, r *http.Request) {
	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	action := store.PrintAction(chi.URLParam(r, "action"))
	if !store.ValidPrintAction(action) {
		app.notFoundResponse(w, r, fmt.Errorf("unknown print action %q", action))
		return
	}
	var payload PrintActionPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	payload.Message = strings.TrimSpace(payload.Message)
	switch {
	case action == store.PrintRequestChanges && payload.Message == "":
		app.badRequestResponse(w, r, errors.New("tell the team what to change"))
		return
	case action == store.PrintStart && (payload.PrinterID == "" || payload.EstMinutes < 1):
		app.badRequestResponse(w, r, errors.New("pick a printer and how long the print will take"))
		return
	}

	job, err := app.store.Prints.Act(r.Context(), chi.URLParam(r, "jobID"), admin.ID, action, store.PrintActionInput{
		Message:    payload.Message,
		PrinterID:  payload.PrinterID,
		EstMinutes: payload.EstMinutes,
	})
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	app.notifyPrintJob(r.Context(), job, action, payload.UTCOffsetMinutes)
	if err := app.jsonResponse(w, http.StatusOK, PrintJobResponse{Job: app.printJobView(r.Context(), *job, true)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// downloadPrintFileHandler streams a print's STL.
//
//	@Summary		Download a 3D print's STL (Admin)
//	@Description	The STL exactly as the team uploaded it, as an attachment under the name they gave it, for the slicer and the in-page preview. Sent gzipped as stored when the client accepts it; cached for good when ?v is the job's file_version.
//	@Tags			admin/prints
//	@Produce		model/stl
//	@Param			jobID	path		string	true	"Print job ID"
//	@Param			v		query		string	false	"The job's file_version"
//	@Success		200		{file}		binary
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/prints/{jobID}/file [get]
func (app *application) downloadPrintFileHandler(w http.ResponseWriter, r *http.Request) {
	job, err := app.store.Prints.GetJob(r.Context(), chi.URLParam(r, "jobID"))
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	app.servePrintFile(w, r, job)
}

type PrinterPayload struct {
	Name         string `json:"name" validate:"required,max=60"`
	Offline      bool   `json:"offline"`
	DisplayOrder int    `json:"display_order" validate:"min=0,max=1000"`
}

type PrintersResponse struct {
	Printers []store.Printer `json:"printers"`
}

type PrinterResponse struct {
	Printer store.Printer `json:"printer"`
}

// listPrintersHandler returns the print desk's printers.
//
//	@Summary	List printers (Admin)
//	@Tags		admin/prints
//	@Produce	json
//	@Success	200	{object}	PrintersResponse
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/admin/printers [get]
func (app *application) listPrintersHandler(w http.ResponseWriter, r *http.Request) {
	printers, err := app.store.Prints.ListPrinters(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintersResponse{Printers: printers}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// readPrinterPayload parses and validates a printer from the body.
func (app *application) readPrinterPayload(w http.ResponseWriter, r *http.Request) (store.Printer, bool) {
	var payload PrinterPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return store.Printer{}, false
	}
	payload.Name = strings.TrimSpace(payload.Name)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return store.Printer{}, false
	}
	return store.Printer{Name: payload.Name, Offline: payload.Offline, DisplayOrder: payload.DisplayOrder}, true
}

// createPrinterHandler adds a printer to the desk.
//
//	@Summary	Add a printer (Admin)
//	@Tags		admin/prints
//	@Accept		json
//	@Produce	json
//	@Param		printer	body		PrinterPayload	true	"Printer"
//	@Success	201		{object}	PrinterResponse
//	@Failure	400		{object}	object{error=string}
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/admin/printers [post]
func (app *application) createPrinterHandler(w http.ResponseWriter, r *http.Request) {
	printer, ok := app.readPrinterPayload(w, r)
	if !ok {
		return
	}
	if err := app.store.Prints.CreatePrinter(r.Context(), &printer); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusCreated, PrinterResponse{Printer: printer}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updatePrinterHandler renames a printer, reorders it, or takes it offline.
//
//	@Summary		Update a printer (Admin)
//	@Description	Taking a printer offline keeps it off the start menu; a print already running on it carries on.
//	@Tags			admin/prints
//	@Accept			json
//	@Produce		json
//	@Param			printerID	path		string			true	"Printer ID"
//	@Param			printer		body		PrinterPayload	true	"Printer"
//	@Success		200			{object}	PrinterResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/printers/{printerID} [put]
func (app *application) updatePrinterHandler(w http.ResponseWriter, r *http.Request) {
	printer, ok := app.readPrinterPayload(w, r)
	if !ok {
		return
	}
	printer.ID = chi.URLParam(r, "printerID")
	if err := app.store.Prints.UpdatePrinter(r.Context(), &printer); err != nil {
		app.printStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrinterResponse{Printer: printer}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deletePrinterHandler removes a printer that isn't running anything.
//
//	@Summary		Delete a printer (Admin)
//	@Description	Refused while it is printing. Past prints keep their history.
//	@Tags			admin/prints
//	@Param			printerID	path	string	true	"Printer ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/printers/{printerID} [delete]
func (app *application) deletePrinterHandler(w http.ResponseWriter, r *http.Request) {
	if err := app.store.Prints.DeletePrinter(r.Context(), chi.URLParam(r, "printerID")); err != nil {
		app.printStoreError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type PrintRequestSchemaPayload struct {
	Fields []store.ApplicationSchemaField `json:"fields" validate:"required,dive"`
}

// getPrintRequestSchema returns the 3D print form's questions.
//
//	@Summary		Get 3D print request schema (Super Admin)
//	@Description	The questions on the 3D print form. The STL, copies and team emails are fixed parts of the form, not fields here.
//	@Tags			superadmin/settings
//	@Produce		json
//	@Success		200	{object}	PrintRequestSchemaPayload
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/print-request-schema [get]
func (app *application) getPrintRequestSchema(w http.ResponseWriter, r *http.Request) {
	fields, err := app.store.Settings.GetPrintRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintRequestSchemaPayload{Fields: fields}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updatePrintRequestSchema replaces the 3D print form's questions.
//
//	@Summary	Update 3D print request schema (Super Admin)
//	@Tags		superadmin/settings
//	@Accept		json
//	@Produce	json
//	@Param		fields	body		PrintRequestSchemaPayload	true	"Schema fields to set"
//	@Success	200		{object}	PrintRequestSchemaPayload
//	@Failure	400		{object}	object{error=string}
//	@Failure	401		{object}	object{error=string}
//	@Failure	403		{object}	object{error=string}
//	@Failure	500		{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/print-request-schema [put]
func (app *application) updatePrintRequestSchema(w http.ResponseWriter, r *http.Request) {
	var req PrintRequestSchemaPayload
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
	if err := app.store.Settings.UpdatePrintRequestSchema(r.Context(), req.Fields); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

type PrintRequestsEnabledPayload struct {
	Enabled bool `json:"enabled"`
}

// getPrintRequestsEnabled returns whether 3D prints are open.
//
//	@Summary	Get 3D prints enabled (Super Admin)
//	@Tags		superadmin/settings
//	@Produce	json
//	@Success	200	{object}	PrintRequestsEnabledPayload
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/print-requests-enabled [get]
func (app *application) getPrintRequestsEnabled(w http.ResponseWriter, r *http.Request) {
	enabled, err := app.store.Settings.GetPrintRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintRequestsEnabledPayload{Enabled: enabled}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setPrintRequestsEnabled opens or closes 3D prints.
//
//	@Summary		Set 3D prints enabled (Super Admin)
//	@Description	Opens or closes 3D prints for checked-in hackers, separately from hardware requests. Closed by default.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			payload	body		PrintRequestsEnabledPayload	true	"Open or close prints"
//	@Success		200		{object}	PrintRequestsEnabledPayload
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/print-requests-enabled [put]
func (app *application) setPrintRequestsEnabled(w http.ResponseWriter, r *http.Request) {
	var req PrintRequestsEnabledPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Settings.SetPrintRequestsEnabled(r.Context(), req.Enabled); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getPrintBedSize returns the bed size models are checked against.
//
//	@Summary	Get print bed size (Super Admin)
//	@Tags		superadmin/settings
//	@Produce	json
//	@Success	200	{object}	store.PrintBedSize
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/print-bed-size [get]
func (app *application) getPrintBedSize(w http.ResponseWriter, r *http.Request) {
	bed, err := app.store.Settings.GetPrintBedSize(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, bed); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setPrintBedSize records the largest build volume at the desk.
//
//	@Summary		Set print bed size (Super Admin)
//	@Description	The largest build volume at the desk, in millimetres. The print form warns a team whose model won't fit; it never refuses one.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			bed	body		store.PrintBedSize	true	"Bed size in mm"
//	@Success		200	{object}	store.PrintBedSize
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/print-bed-size [put]
func (app *application) setPrintBedSize(w http.ResponseWriter, r *http.Request) {
	var bed store.PrintBedSize
	if err := readJSON(w, r, &bed); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(bed); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Settings.SetPrintBedSize(r.Context(), bed); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, bed); err != nil {
		app.internalServerError(w, r, err)
	}
}
