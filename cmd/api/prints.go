package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"io"
	"mime"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/slug"
	"github.com/hackutd/harp/internal/store"
)

// 3D prints. Hackers who can open the hardware page send an STL for their
// team; organizers review it, queue it, run it on one of the desk's printers
// and hand it over. The whole team hears about each step.

const (
	// printMaxActiveJobs caps the prints in motion a team can have, so one
	// team can't take over a handful of printers.
	printMaxActiveJobs = 2
	printMaxCopies     = 4
	// printPushTTL: a print update is stale once the day has moved on.
	printPushTTL = 6 * time.Hour
)

type PrintJobView struct {
	store.PrintJob
	// FileVersion names the uploaded file; pass it as ?v to the file route
	// and the browser caches the STL for good.
	FileVersion string               `json:"file_version"`
	Members     []HardwareMemberView `json:"members"`
	// EstStartAt is when a queued print should start, estimated from the
	// queue; the team's page only, and absent when no printer is in service.
	EstStartAt *time.Time `json:"est_start_at,omitempty"`
}

// printDefaultMinutes stands in for a print's length in the wait estimate
// until the desk has estimated any.
const printDefaultMinutes = 60

// estimatePrintStarts says when each of the first n queued prints should
// start. In queue order, each goes to whichever printer comes free first: a
// running print comes off at its estimate (now, once overdue) and every print
// takes the average estimate. Nil when no printer is in service.
func estimatePrintStarts(now time.Time, clock store.PrintQueueClock, n int) []time.Time {
	avg := time.Duration(clock.AvgMinutes * float64(time.Minute))
	if avg <= 0 {
		avg = printDefaultMinutes * time.Minute
	}
	free := make([]time.Time, 0, len(clock.Running)+clock.IdlePrinters)
	for _, run := range clock.Running {
		end := run.StartedAt.Add(avg)
		if run.EstMinutes != nil {
			end = run.StartedAt.Add(time.Duration(*run.EstMinutes) * time.Minute)
		}
		free = append(free, maxTime(end, now))
	}
	for range clock.IdlePrinters {
		free = append(free, now)
	}
	if len(free) == 0 {
		return nil
	}
	starts := make([]time.Time, n)
	for i := range starts {
		k := 0
		for j := range free {
			if free[j].Before(free[k]) {
				k = j
			}
		}
		starts[i] = free[k]
		free[k] = free[k].Add(avg)
	}
	return starts
}

func maxTime(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

// attachPrintStarts fills in when each of the team's queued prints should
// start. The queue itself stays with the desk; only the estimate goes out.
func (app *application) attachPrintStarts(ctx context.Context, views []PrintJobView) error {
	n := 0
	for _, v := range views {
		if v.QueuePosition != nil {
			n = max(n, *v.QueuePosition+1)
		}
	}
	if n == 0 {
		return nil
	}
	clock, err := app.store.Prints.QueueClock(ctx)
	if err != nil {
		return err
	}
	starts := estimatePrintStarts(time.Now(), clock, n)
	if starts == nil {
		return nil
	}
	for i := range views {
		if pos := views[i].QueuePosition; pos != nil {
			start := starts[*pos]
			views[i].EstStartAt = &start
		}
	}
	return nil
}

// printJobView shapes a job for the portal. Organizers see each member's
// photo, to match faces at pickup; the team doesn't see who decided.
func (app *application) printJobView(ctx context.Context, job store.PrintJob, staff bool) PrintJobView {
	v := PrintJobView{
		PrintJob:    job,
		FileVersion: printFileVersion(job.FilePath),
		Members:     make([]HardwareMemberView, len(job.Members)),
	}
	for i, m := range job.Members {
		v.Members[i] = HardwareMemberView{HardwareRequestMember: m}
		if staff {
			v.Members[i].PhotoURL = app.photoURL(ctx, m.PhotoPath, m.ProfilePictureURL)
		}
	}
	if !staff {
		v.DecidedByEmail = nil
	}
	return v
}

func (app *application) printJobViews(ctx context.Context, jobs []store.PrintJob, staff bool) []PrintJobView {
	views := make([]PrintJobView, len(jobs))
	for i, job := range jobs {
		views[i] = app.printJobView(ctx, job, staff)
	}
	return views
}

// printStoreError maps the print store's refusals onto responses.
func (app *application) printStoreError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrPrintJobState), errors.Is(err, store.ErrConflict):
		app.conflictResponse(w, r, err)
	case errors.Is(err, store.ErrPrinterNotFound):
		app.badRequestResponse(w, r, err)
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, err)
	default:
		app.internalServerError(w, r, err)
	}
}

func printStoragePrefix(hackathonName string) string {
	return fmt.Sprintf("hackathons/%s/prints/", slug.Hackathon(hackathonName))
}

// printObjectOwner returns the user a print upload path was issued to, for
// paths shaped hackathons/<event>/prints/<user>/<random>.stl.
func printObjectOwner(objectPath string) (string, bool) {
	parts := strings.Split(objectPath, "/")
	if len(parts) != 5 ||
		parts[0] != strings.TrimSuffix(hackathonStorageRootPrefix, "/") ||
		parts[1] == "" ||
		parts[2] != "prints" ||
		parts[3] == "" ||
		len(parts[4]) != randomResumeObjectIDBytes*2+len(".stl") ||
		!strings.HasSuffix(parts[4], ".stl") {
		return "", false
	}
	return parts[3], true
}

// printFileVersion is an upload's random object name. Every upload, a fix
// included, gets a new one, so the bytes behind a version never change.
func printFileVersion(objectPath string) string {
	return strings.TrimSuffix(path.Base(objectPath), ".stl")
}

// printPreviewPath is where the picture of a print's model sits, beside its
// STL. The sender's browser draws it, so cards never load the model itself.
func printPreviewPath(stlPath string) string {
	return strings.TrimSuffix(stlPath, ".stl") + ".png"
}

// setPrintCache caches a print's file or picture for good when ?v names the
// current upload.
func setPrintCache(w http.ResponseWriter, r *http.Request, job *store.PrintJob) {
	if r.URL.Query().Get("v") == printFileVersion(job.FilePath) {
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "private, no-store")
	}
}

// servePrintFile streams a job's STL, cached for good when ?v names the
// current upload. Uploads are stored gzipped, and a client that takes gzip
// gets those bytes as they are; the browser unzips them back to the exact file.
func (app *application) servePrintFile(w http.ResponseWriter, r *http.Request, job *store.PrintJob) {
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "file uploads are not configured")
		return
	}
	var (
		obj      io.ReadCloser
		encoding string
		err      error
	)
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		obj, encoding, err = app.gcsClient.OpenRawObject(r.Context(), job.FilePath)
	} else {
		obj, err = app.gcsClient.OpenObject(r.Context(), job.FilePath)
	}
	if errors.Is(err, gcs.ErrObjectNotExist) {
		app.notFoundResponse(w, r, errors.New("the file is gone from storage"))
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	defer obj.Close()

	w.Header().Set("Content-Type", gcs.ModelContentType)
	if encoding != "" {
		w.Header().Set("Content-Encoding", encoding)
		w.Header().Add("Vary", "Accept-Encoding")
	}
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": job.FileName}))
	setPrintCache(w, r, job)
	// No Content-Length: the body goes out chunked, which Cloud Run streams
	// past its 32 MiB buffered response limit.
	if _, err := io.Copy(w, obj); err != nil && r.Context().Err() == nil {
		// A client leaving mid-download (a click to another print) is normal.
		app.logger.Warnw("print file download cut short", "job_id", job.ID, "error", err)
	}
}

// readPrintFile reads an uploaded STL back from storage and parses it. A
// missing or unreadable model is the client's fault: 400 with the reason.
// Storage unzips it on the way, so the size cap holds for the real file, not
// just the gzip the signed upload capped. The file itself is never rewritten:
// the desk downloads exactly what was sent.
func (app *application) readPrintFile(w http.ResponseWriter, r *http.Request, objectPath, fileName string) (store.PrintFile, bool) {
	file := store.PrintFile{Path: objectPath, Name: printFileName(fileName)}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "file uploads are not configured")
		return file, false
	}
	obj, err := app.gcsClient.OpenObject(r.Context(), objectPath)
	if errors.Is(err, gcs.ErrObjectNotExist) {
		app.badRequestResponse(w, r, errors.New("upload the STL before sending the print"))
		return file, false
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return file, false
	}
	defer obj.Close()
	// shortcut: reads the whole file (≤ 50 MB) into memory; stream the parse if prints ever arrive many at once.
	data, err := io.ReadAll(io.LimitReader(obj, gcs.MaxModelSizeBytes+1))
	if err != nil {
		app.internalServerError(w, r, err)
		return file, false
	}
	if len(data) > gcs.MaxModelSizeBytes {
		app.badRequestResponse(w, r, fmt.Errorf("STLs can be at most %d MB", gcs.MaxModelSizeBytes>>20))
		return file, false
	}
	model, err := parseSTL(data)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return file, false
	}
	file.Triangles, file.SizeMM = model.Triangles, model.Size
	return file, true
}

// printFileName keeps the base of what the browser called the file.
func printFileName(name string) string {
	name = strings.TrimSpace(path.Base(strings.ReplaceAll(name, `\`, "/")))
	if name == "." || name == "/" || name == "" {
		return "model.stl"
	}
	return name
}

type PrintsPageResponse struct {
	Jobs   []PrintJobView                 `json:"jobs"`
	Schema []store.ApplicationSchemaField `json:"schema"`
	// RequestsOpen and CheckedIn both have to hold to send a print.
	RequestsOpen  bool               `json:"requests_open"`
	CheckedIn     bool               `json:"checked_in"`
	MaxActiveJobs int                `json:"max_active_jobs"`
	MaxCopies     int                `json:"max_copies"`
	MaxFileBytes  int                `json:"max_file_bytes"`
	Bed           store.PrintBedSize `json:"bed"`
	// Printers is each printer at the desk and whether it's printing, free
	// or down; whose print is on which stays with the desk.
	Printers []store.PrinterState `json:"printers"`
}

// getPrintsPageHandler returns the 3D prints tab in one call.
//
//	@Summary		Get 3D prints page
//	@Description	The caller's team prints, each queued one with how many are ahead of it and when it should start (est_start_at, simulated from the running prints' estimates, the printers in service and the average estimate), the print form, the bed size models are checked against, each printer and whether it is printing, free or offline (never whose print it is), and whether the caller can send a print (requests open and checked in). For hackers with a confirmed RSVP, and organizers.
//	@Tags			prints
//	@Produce		json
//	@Success		200	{object}	PrintsPageResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints [get]
func (app *application) getPrintsPageHandler(w http.ResponseWriter, r *http.Request) {
	user, elig, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}

	jobs, err := app.store.Prints.ListForUser(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	fullSchema, err := app.store.Settings.GetPrintRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)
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
	printers, err := app.store.Prints.PrinterStates(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	views := app.printJobViews(r.Context(), jobs, false)
	if err := app.attachPrintStarts(r.Context(), views); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, PrintsPageResponse{
		Jobs:          views,
		Schema:        schema,
		RequestsOpen:  open,
		CheckedIn:     elig.CheckedIn,
		MaxActiveJobs: printMaxActiveJobs,
		MaxCopies:     printMaxCopies,
		MaxFileBytes:  gcs.MaxModelSizeBytes,
		Bed:           bed,
		Printers:      printers,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type PrintUploadURLResponse struct {
	UploadURL string `json:"upload_url"`
	FilePath  string `json:"file_path"`
	// PreviewUploadURL takes a PNG of the model for the print's card.
	PreviewUploadURL string `json:"preview_upload_url"`
}

// printUploadURLHandler signs an upload for an STL and its picture.
//
//	@Summary		Get an STL upload URL
//	@Description	A signed URL to PUT one gzipped STL to (Content-Type model/stl, Content-Encoding gzip, at most 50 MB), the path to send the print with, and a signed URL to PUT a PNG of the model to (image/png, at most 2 MB) for the print's card. The caller must be checked in.
//	@Tags			prints
//	@Produce		json
//	@Success		200	{object}	PrintUploadURLResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Failure		503	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints/upload-url [post]
func (app *application) printUploadURLHandler(w http.ResponseWriter, r *http.Request) {
	user, elig, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}
	// Not gated on requests being open: a team fixing a file the desk sent
	// back uploads through here too.
	if !elig.CheckedIn {
		app.forbiddenMessageResponse(w, r, errors.New("check in at the event before sending a print"))
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "file uploads are not configured")
		return
	}
	randomID, err := randomHex(randomResumeObjectIDBytes)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	hackathonName, err := app.store.Settings.GetHackathonName(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	objectPath := fmt.Sprintf("%s%s/%s.stl", printStoragePrefix(hackathonName), user.ID, randomID)
	uploadURL, err := app.gcsClient.GenerateModelUploadURL(r.Context(), objectPath)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	previewURL, err := app.gcsClient.GenerateImageUploadURL(r.Context(), printPreviewPath(objectPath), "image/png")
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintUploadURLResponse{
		UploadURL:        uploadURL,
		FilePath:         objectPath,
		PreviewUploadURL: previewURL,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type CreatePrintJobPayload struct {
	FilePath  string          `json:"file_path" validate:"required,max=512"`
	FileName  string          `json:"file_name" validate:"required,max=200"`
	Copies    int             `json:"copies" validate:"min=1,max=4"`
	Responses json.RawMessage `json:"responses" swaggertype:"object"`
}

type PrintJobResponse struct {
	Job PrintJobView `json:"job"`
}

// createPrintJobHandler sends an uploaded STL to the print desk.
//
//	@Summary		Send a 3D print
//	@Description	Files a pending print of an STL uploaded through POST /prints/upload-url, for the caller's team as it stands now (a caller with no team gets one of their own). The caller must be checked in and prints open; the team can have at most two prints in progress. The file is checked to be a valid STL and its size recorded.
//	@Tags			prints
//	@Accept			json
//	@Produce		json
//	@Param			job	body		CreatePrintJobPayload	true	"File, copies and answers"
//	@Success		201	{object}	PrintJobResponse
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}	"Prints closed, or the caller isn't checked in; the message says which"
//	@Failure		409	{object}	object{error=string}	"The team already has the most prints in progress allowed"
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints [post]
func (app *application) createPrintJobHandler(w http.ResponseWriter, r *http.Request) {
	user, elig, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}
	open, err := app.store.Settings.GetPrintRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if !open {
		app.forbiddenMessageResponse(w, r, errors.New("3D prints aren't open right now"))
		return
	}
	if !elig.CheckedIn {
		app.forbiddenMessageResponse(w, r, errors.New("check in at the event before sending a print"))
		return
	}

	var req CreatePrintJobPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if owner, ok := printObjectOwner(req.FilePath); !ok || owner != user.ID {
		app.badRequestResponse(w, r, errors.New("invalid file_path"))
		return
	}

	team, err := app.ensureTeam(r.Context(), user)
	if err != nil {
		app.teamStoreError(w, r, err)
		return
	}
	active, err := app.store.Prints.CountActiveForTeam(r.Context(), team.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if active >= printMaxActiveJobs {
		app.conflictResponse(w, r, fmt.Errorf("your team already has %d prints in progress; wait for one to be picked up", active))
		return
	}

	fullSchema, err := app.store.Settings.GetPrintRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)
	responses := map[string]interface{}{}
	if len(req.Responses) > 0 {
		if err := json.Unmarshal(req.Responses, &responses); err != nil {
			app.badRequestResponse(w, r, errors.New("responses must be a JSON object"))
			return
		}
	}
	if validationErrors := validateResponses(schema, responses, finalValidation); len(validationErrors) > 0 {
		app.validationErrorResponse(w, r, validationErrors)
		return
	}
	stored, err := json.Marshal(responses)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	file, ok := app.readPrintFile(w, r, req.FilePath, req.FileName)
	if !ok {
		return
	}
	created, err := app.store.Prints.CreateJob(r.Context(), user.ID, team.ID, teamMemberIDs(team, user.ID), file, req.Copies, stored)
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusCreated, PrintJobResponse{
		Job: app.printJobView(r.Context(), *created, false),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type ReplacePrintFilePayload struct {
	FilePath string `json:"file_path" validate:"required,max=512"`
	FileName string `json:"file_name" validate:"required,max=200"`
	// Message is an optional note to the desk sent with the file.
	Message string `json:"message" validate:"max=1000"`
}

// replacePrintFileHandler swaps in a fixed STL for a print the desk sent back.
//
//	@Summary		Re-upload a 3D print's file
//	@Description	Any teammate replaces the STL on a print the desk asked to change, uploaded through POST /prints/upload-url, with an optional note to the desk in team_message (empty clears an earlier one). The print goes back up for review and keeps its place in line. 404 unless the caller is on the team.
//	@Tags			prints
//	@Accept			json
//	@Produce		json
//	@Param			jobID	path		string					true	"Print job ID"
//	@Param			file	body		ReplacePrintFilePayload	true	"Uploaded file"
//	@Success		200		{object}	PrintJobResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"The desk didn't ask for changes, or it moved on"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints/{jobID}/file [post]
func (app *application) replacePrintFileHandler(w http.ResponseWriter, r *http.Request) {
	user, _, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}
	var req ReplacePrintFilePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	req.Message = strings.TrimSpace(req.Message)
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if owner, ok := printObjectOwner(req.FilePath); !ok || owner != user.ID {
		app.badRequestResponse(w, r, errors.New("invalid file_path"))
		return
	}
	file, ok := app.readPrintFile(w, r, req.FilePath, req.FileName)
	if !ok {
		return
	}
	job, err := app.store.Prints.ReplaceFile(r.Context(), chi.URLParam(r, "jobID"), user.ID, file, req.Message)
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintJobResponse{Job: app.printJobView(r.Context(), *job, false)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type ReplyPrintJobPayload struct {
	Message string `json:"message" validate:"required,max=1000"`
}

// replyPrintJobHandler answers the desk's request for changes in words, for a
// file the team thinks is fine or a question about what to change.
//
//	@Summary		Reply to a 3D print sent back for changes
//	@Description	Any teammate answers a print the desk asked to change with a message instead of a new file. The print goes back up for review with the message and keeps its place in line; a later re-upload clears it. 404 unless the caller is on the team.
//	@Tags			prints
//	@Accept			json
//	@Produce		json
//	@Param			jobID	path		string					true	"Print job ID"
//	@Param			reply	body		ReplyPrintJobPayload	true	"Message to the desk"
//	@Success		200		{object}	PrintJobResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"The desk didn't ask for changes, or it moved on"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints/{jobID}/reply [post]
func (app *application) replyPrintJobHandler(w http.ResponseWriter, r *http.Request) {
	user, _, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}
	var req ReplyPrintJobPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	req.Message = strings.TrimSpace(req.Message)
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	job, err := app.store.Prints.Reply(r.Context(), chi.URLParam(r, "jobID"), user.ID, req.Message)
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintJobResponse{Job: app.printJobView(r.Context(), *job, false)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// cancelPrintJobHandler withdraws a print before it starts.
//
//	@Summary		Cancel a 3D print
//	@Description	Any teammate withdraws a print that hasn't started printing. 404 unless the caller is on the team.
//	@Tags			prints
//	@Produce		json
//	@Param			jobID	path		string	true	"Print job ID"
//	@Success		200		{object}	PrintJobResponse
//	@Failure		401		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"Already printing or closed"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints/{jobID}/cancel [post]
func (app *application) cancelPrintJobHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	job, err := app.store.Prints.Cancel(r.Context(), chi.URLParam(r, "jobID"), user.ID)
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, PrintJobResponse{Job: app.printJobView(r.Context(), *job, false)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getPrintPreviewHandler serves the picture of a print's model to its team,
// for their print card.
//
//	@Summary		Get a 3D print's picture
//	@Description	The PNG of the model that the sender's browser drew, for someone on the print's team (or an organizer). Cached for good when ?v is the job's file_version. 404 unless the caller is on the team, or when the print has no picture.
//	@Tags			prints
//	@Produce		png
//	@Param			jobID	path		string	true	"Print job ID"
//	@Param			v		query		string	false	"The job's file_version"
//	@Success		200		{file}		binary
//	@Failure		401		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/prints/{jobID}/preview [get]
func (app *application) getPrintPreviewHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	job, err := app.store.Prints.GetJob(r.Context(), chi.URLParam(r, "jobID"))
	if err != nil {
		app.printStoreError(w, r, err)
		return
	}
	onTeam := slices.ContainsFunc(job.Members, func(m store.PrintJobMember) bool { return m.UserID == user.ID })
	// Someone who joined the team after it sent the print sees it in their list too.
	if !onTeam && job.TeamID != nil && !isOrganizer(user) {
		team, err := app.store.Teams.GetForUser(r.Context(), user.ID)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			app.internalServerError(w, r, err)
			return
		}
		onTeam = err == nil && team.ID == *job.TeamID
	}
	if !onTeam && !isOrganizer(user) {
		app.notFoundResponse(w, r, errors.New("print not found"))
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "file uploads are not configured")
		return
	}
	noPicture := errors.New("this print has no picture")
	obj, err := app.gcsClient.OpenObject(r.Context(), printPreviewPath(job.FilePath))
	if errors.Is(err, gcs.ErrObjectNotExist) {
		app.notFoundResponse(w, r, noPicture)
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	defer obj.Close()
	data, err := io.ReadAll(io.LimitReader(obj, gcs.MaxImageSizeBytes+1))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	// The sender's browser made this file, so it only goes out as a real PNG.
	if _, format, err := image.DecodeConfig(bytes.NewReader(data)); err != nil || format != "png" || len(data) > gcs.MaxImageSizeBytes {
		app.notFoundResponse(w, r, noPicture)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	setPrintCache(w, r, job)
	_, _ = w.Write(data)
}

// printJobURL opens the team's requests page on one print's card.
func printJobURL(id string) string {
	return hardwareRequestsURL + "?print=" + id
}

// notifyPrintJob tells every teammate what the desk just did with their
// print, in their feed and by push. Changes, rejection and a finished print
// also go out by email. offsetMinutes is the organizer's UTC offset, so the
// finish time reads in the venue's local time.
func (app *application) notifyPrintJob(ctx context.Context, job *store.PrintJob, action store.PrintAction, offsetMinutes int) {
	var title, body, emailKey string
	switch action {
	case store.PrintApprove:
		title, body = "Your print is in the queue", "It's next in line."
		if job.QueuePosition != nil && *job.QueuePosition > 0 {
			body = fmt.Sprintf("%d ahead of it.", *job.QueuePosition)
		}
	case store.PrintRequestChanges:
		title, body, emailKey = "Your print needs changes", job.StaffMessage, mailer.KeyPrintChanges
	case store.PrintReject:
		title, body, emailKey = "Your print won't be printed", job.StaffMessage, mailer.KeyPrintRejected
		if body == "" {
			body = "Open Harp for details."
		}
	case store.PrintStart:
		title, body = "Your print started", "It's printing."
		if job.PrinterName != nil && job.StartedAt != nil && job.EstMinutes != nil {
			done := job.StartedAt.Add(time.Duration(*job.EstMinutes) * time.Minute)
			body = fmt.Sprintf("On %s, done around %s.", *job.PrinterName, hardwareLocalClock(done, offsetMinutes))
		}
	case store.PrintRetry:
		title, body = "Your print is being retried", "The first try failed, so it's back in line ahead of newer prints."
		if job.StaffMessage != "" {
			body = job.StaffMessage
		}
	case store.PrintDone:
		title, body, emailKey = "Your 3D print is ready", "Pick it up at ECSW 1.160 - Workshop.", mailer.KeyPrintReady
	default:
		return
	}
	body = job.FileName + ": " + body

	data := mailer.TemplateData{Note: job.StaffMessage, PrintFile: job.FileName}
	for _, m := range job.Members {
		app.notifyUser(ctx, m.UserID, title, body, printJobURL(job.ID), printPushTTL)
		if emailKey == "" {
			continue
		}
		name := ""
		if m.FirstName != nil {
			name = *m.FirstName
		}
		app.backgroundJobs.Add(1)
		go func() {
			defer app.backgroundJobs.Done()
			if err := app.mailer.SendKeyEmail(m.Email, name, emailKey, data); err != nil {
				app.logger.Errorw("failed to send print email", "error", err, "user_id", m.UserID, "key", emailKey)
			}
		}()
	}
}
