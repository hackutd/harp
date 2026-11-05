package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"image"
	pngenc "image/png"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"

	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

const printPath = "hackathons/hackutd-2026/prints/user-1/0123456789abcdef0123456789abcdef.stl"

func printsRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Post("/prints", app.createPrintJobHandler)
	r.Post("/admin/prints/{jobID}/{action}", app.printActionHandler)
	r.Get("/admin/prints/{jobID}/file", app.downloadPrintFileHandler)
	r.Get("/prints/{jobID}/preview", app.getPrintPreviewHandler)
	r.Post("/prints/{jobID}/reply", app.replyPrintJobHandler)
	return r
}

func TestReplyPrintJob(t *testing.T) {
	reply := func(app *application, message string) *http.Response {
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Once()
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/prints/job-1/reply", ReplyPrintJobPayload{Message: message})
		return executeRequest(req, printsRouter(app)).Result()
	}

	t.Run("a blank reply is refused", func(t *testing.T) {
		app := newTestApplication(t)
		res := reply(app, "   ")
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
		app.store.Prints.(*storemock.MockPrintsStore).AssertNotCalled(t, "Reply", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("sends the trimmed reply and returns the job", func(t *testing.T) {
		app := newTestApplication(t)
		prints := app.store.Prints.(*storemock.MockPrintsStore)
		job := &store.PrintJob{ID: "job-1", Status: store.PrintPending, TeamMessage: "Print it as is"}
		prints.On("Reply", mock.Anything, "job-1", "user-1", "Print it as is").Return(job, nil).Once()

		res := reply(app, "  Print it as is \n")
		assert.Equal(t, http.StatusOK, res.StatusCode)
		prints.AssertExpectations(t)
	})

	t.Run("a job that moved on is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		prints := app.store.Prints.(*storemock.MockPrintsStore)
		prints.On("Reply", mock.Anything, "job-1", "user-1", "Hi").Return(nil, store.ErrPrintJobState).Once()

		res := reply(app, "Hi")
		assert.Equal(t, http.StatusConflict, res.StatusCode)
	})
}

func TestPrintObjectOwner(t *testing.T) {
	owner, ok := printObjectOwner(printPath)
	assert.True(t, ok)
	assert.Equal(t, "user-1", owner)

	for _, bad := range []string{
		"hackathons/hackutd-2026/resumes/user-1/0123456789abcdef0123456789abcdef.stl",
		"hackathons/hackutd-2026/prints/user-1/0123456789abcdef0123456789abcdef.pdf",
		"hackathons/hackutd-2026/prints/user-1/short.stl",
		"hackathons/hackutd-2026/prints/user-1/../0123456789abcdef0123456789abcdef.stl",
		"prints/user-1/0123456789abcdef0123456789abcdef.stl",
	} {
		_, ok := printObjectOwner(bad)
		assert.False(t, ok, bad)
	}
	assert.True(t, isHackathonUploadPath(printPath), "a reset sweeps print uploads")
	assert.True(t, isHackathonUploadPath(printPreviewPath(printPath)), "and their pictures")
	assert.False(t, isHackathonUploadPath("hackathons/hackutd-2026/prints/user-1/short.png"))
}

func TestPrintFileName(t *testing.T) {
	assert.Equal(t, "mount.stl", printFileName(`C:\Users\ada\mount.stl`))
	assert.Equal(t, "mount.stl", printFileName("../../mount.stl"))
	assert.Equal(t, "model.stl", printFileName("  "))
}

func TestCreatePrintJob(t *testing.T) {
	tri := [3][3]float32{{0, 0, 0}, {40, 0, 0}, {0, 20, 10}}
	payload := func() CreatePrintJobPayload {
		return CreatePrintJobPayload{
			FilePath: printPath, FileName: "mount.stl", Copies: 2,
			Responses: json.RawMessage(`{"print_purpose":"A phone mount"}`),
		}
	}
	// ready sets up a checked-in hacker, a team of one, with prints open.
	ready := func(t *testing.T) (*application, *storemock.MockPrintsStore, *storemock.MockSettingsStore) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		prints := app.store.Prints.(*storemock.MockPrintsStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true, CheckedIn: true}, nil).Once()
		settings.On("GetPrintRequestsEnabled", mock.Anything).Return(true, nil).Once()
		app.store.Teams.(*storemock.MockTeamsStore).On("GetForUser", mock.Anything, "user-1").
			Return(testTeam("team-1", "user-1"), nil).Maybe()
		return app, prints, settings
	}
	post := func(app *application, body any) *http.Response {
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/prints", body)
		return executeRequest(req, printsRouter(app)).Result()
	}
	bodyOf := func(res *http.Response) string {
		b, _ := io.ReadAll(res.Body)
		return string(b)
	}

	t.Run("refused while prints are closed", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true, CheckedIn: true}, nil).Once()
		settings.On("GetPrintRequestsEnabled", mock.Anything).Return(false, nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusForbidden, res.StatusCode)
		assert.Contains(t, bodyOf(res), "aren't open right now")
	})

	t.Run("refused before check-in", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Once()
		settings.On("GetPrintRequestsEnabled", mock.Anything).Return(true, nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusForbidden, res.StatusCode)
		assert.Contains(t, bodyOf(res), "check in")
	})

	t.Run("refuses someone else's upload", func(t *testing.T) {
		app, prints, _ := ready(t)
		p := payload()
		p.FilePath = strings.Replace(printPath, "user-1", "user-2", 1)

		res := post(app, p)
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
		prints.AssertNotCalled(t, "CreateJob", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("refuses a team already on two prints", func(t *testing.T) {
		app, prints, _ := ready(t)
		prints.On("CountActiveForTeam", mock.Anything, "team-1").Return(printMaxActiveJobs, nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusConflict, res.StatusCode)
		assert.Contains(t, bodyOf(res), "your team already has 2 prints")
		prints.AssertNotCalled(t, "CreateJob", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("refuses a file that isn't an STL", func(t *testing.T) {
		app, prints, settings := ready(t)
		prints.On("CountActiveForTeam", mock.Anything, "team-1").Return(0, nil).Once()
		settings.On("GetPrintRequestSchema", mock.Anything).Return([]store.ApplicationSchemaField{}, nil).Once()
		app.gcsClient.(*gcs.MockClient).On("OpenObject", mock.Anything, printPath).
			Return(io.NopCloser(strings.NewReader("PK\x03\x04 a zip")), nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
		assert.Contains(t, bodyOf(res), "isn't a valid STL")
	})

	t.Run("keeps an ASCII upload exactly as sent", func(t *testing.T) {
		app, prints, settings := ready(t)
		prints.On("CountActiveForTeam", mock.Anything, "team-1").Return(0, nil).Once()
		settings.On("GetPrintRequestSchema", mock.Anything).Return([]store.ApplicationSchemaField{}, nil).Once()
		ascii := "solid m\nvertex 0 0 0\nvertex 40 0 0\nvertex 0 20 10\nendsolid m\n"
		storage := app.gcsClient.(*gcs.MockClient)
		storage.On("OpenObject", mock.Anything, printPath).Return(io.NopCloser(strings.NewReader(ascii)), nil).Once()
		wantFile := store.PrintFile{Path: printPath, Name: "mount.stl", Triangles: 1, SizeMM: [3]float64{40, 20, 10}}
		prints.On("CreateJob", mock.Anything, "user-1", "team-1", []string{"user-1"}, wantFile, 2, mock.Anything).
			Return(&store.PrintJob{ID: "job-1"}, nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusCreated, res.StatusCode, bodyOf(res))
		storage.AssertNotCalled(t, "WriteObject", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("files the print with the model's size", func(t *testing.T) {
		app, prints, settings := ready(t)
		prints.On("CountActiveForTeam", mock.Anything, "team-1").Return(1, nil).Once()
		settings.On("GetPrintRequestSchema", mock.Anything).Return([]store.ApplicationSchemaField{
			{ID: "print_purpose", Type: "textarea", Label: "What is it for?", Required: true},
		}, nil).Once()
		app.gcsClient.(*gcs.MockClient).On("OpenObject", mock.Anything, printPath).
			Return(io.NopCloser(bytes.NewReader(binarySTLFile("", tri))), nil).Once()
		wantFile := store.PrintFile{Path: printPath, Name: "mount.stl", Triangles: 1, SizeMM: [3]float64{40, 20, 10}}
		prints.On("CreateJob", mock.Anything, "user-1", "team-1", []string{"user-1"}, wantFile, 2, mock.Anything).
			Return(&store.PrintJob{ID: "job-1", Status: store.PrintPending, FileName: "mount.stl"}, nil).Once()

		res := post(app, payload())
		assert.Equal(t, http.StatusCreated, res.StatusCode, bodyOf(res))
		prints.AssertExpectations(t)
	})
}

func TestPrintAction(t *testing.T) {
	act := func(app *application, action string, body any) *http.Response {
		req := hardwareRequest(t, newAdminUser(), http.MethodPost, "/admin/prints/job-1/"+action, body)
		return executeRequest(req, printsRouter(app)).Result()
	}

	t.Run("unknown action", func(t *testing.T) {
		res := act(newTestApplication(t), "explode", PrintActionPayload{})
		assert.Equal(t, http.StatusNotFound, res.StatusCode)
	})

	t.Run("asking for changes needs a message", func(t *testing.T) {
		res := act(newTestApplication(t), "changes", PrintActionPayload{Message: "  "})
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
	})

	t.Run("starting needs a printer and an estimate", func(t *testing.T) {
		res := act(newTestApplication(t), "start", PrintActionPayload{EstMinutes: 30})
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
	})

	t.Run("a busy printer or a moved job is a conflict", func(t *testing.T) {
		for _, err := range []error{store.ErrPrinterBusy, store.ErrPrintJobState} {
			app := newTestApplication(t)
			prints := app.store.Prints.(*storemock.MockPrintsStore)
			prints.On("Act", mock.Anything, "job-1", "admin-1", store.PrintStart, mock.Anything).Return(nil, err).Once()

			res := act(app, "start", PrintActionPayload{PrinterID: "33333333-3333-3333-3333-333333333333", EstMinutes: 90})
			assert.Equal(t, http.StatusConflict, res.StatusCode)
		}
	})

	t.Run("starting tells every teammate the printer and finish time, without email", func(t *testing.T) {
		app := newTestApplication(t)
		prints := app.store.Prints.(*storemock.MockPrintsStore)
		notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mail := app.mailer.(*mailer.MockClient)

		started := time.Date(2026, 11, 7, 20, 0, 0, 0, time.UTC) // 3:00 PM CDT
		printer, est := "Printer 3", 90
		job := &store.PrintJob{
			ID: "job-1", Status: store.PrintPrinting, FileName: "mount.stl",
			PrinterName: &printer, StartedAt: &started, EstMinutes: &est,
			Members: []store.PrintJobMember{{UserID: "user-1", Email: "ada@test.com"}, {UserID: "user-2", Email: "bo@test.com"}},
		}
		prints.On("Act", mock.Anything, "job-1", "admin-1", store.PrintStart, store.PrintActionInput{
			PrinterID: "33333333-3333-3333-3333-333333333333", EstMinutes: 90,
		}).Return(job, nil).Once()
		notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.Body == "mount.stl: On Printer 3, done around 4:30 PM." && *n.URL == printJobURL("job-1")
		})).Return(nil).Twice()

		res := act(app, "start", PrintActionPayload{
			PrinterID: "33333333-3333-3333-3333-333333333333", EstMinutes: 90, UTCOffsetMinutes: -300,
		})
		app.backgroundJobs.Wait()
		assert.Equal(t, http.StatusOK, res.StatusCode)
		notifs.AssertExpectations(t)
		mail.AssertNotCalled(t, "SendKeyEmail", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("a finished print emails every teammate", func(t *testing.T) {
		app := newTestApplication(t)
		prints := app.store.Prints.(*storemock.MockPrintsStore)
		notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mail := app.mailer.(*mailer.MockClient)

		ada := "Ada"
		job := &store.PrintJob{
			ID: "job-1", Status: store.PrintReady, FileName: "mount.stl",
			Members: []store.PrintJobMember{{UserID: "user-1", Email: "ada@test.com", FirstName: &ada}, {UserID: "user-2", Email: "bo@test.com"}},
		}
		prints.On("Act", mock.Anything, "job-1", "admin-1", store.PrintDone, mock.Anything).Return(job, nil).Once()
		notifs.On("Create", mock.Anything, mock.Anything).Return(nil).Twice()
		wantData := mock.MatchedBy(func(d mailer.TemplateData) bool { return d.PrintFile == "mount.stl" })
		mail.On("SendKeyEmail", "ada@test.com", "Ada", mailer.KeyPrintReady, wantData).Return(nil).Once()
		mail.On("SendKeyEmail", "bo@test.com", "", mailer.KeyPrintReady, wantData).Return(nil).Once()

		res := act(app, "done", PrintActionPayload{})
		app.backgroundJobs.Wait()
		assert.Equal(t, http.StatusOK, res.StatusCode)
		mail.AssertExpectations(t)
	})
}

func TestDownloadPrintFile(t *testing.T) {
	stl := binarySTLFile("", [3][3]float32{{0, 0, 0}, {40, 0, 0}, {0, 20, 10}})
	var zipped bytes.Buffer
	zw := gzip.NewWriter(&zipped)
	_, _ = zw.Write(stl)
	_ = zw.Close()
	const version = "0123456789abcdef0123456789abcdef"
	// stored is the object as storage keeps it: gzipped (as uploads are now)
	// or plain (as they were before).
	download := func(t *testing.T, url string, acceptGzip, storedGzip bool) *http.Response {
		app := newTestApplication(t)
		app.store.Prints.(*storemock.MockPrintsStore).On("GetJob", mock.Anything, "job-1").
			Return(&store.PrintJob{ID: "job-1", FileName: "mount.stl", FilePath: printPath,
				Members: []store.PrintJobMember{{UserID: "user-1"}}}, nil).Once()
		storage := app.gcsClient.(*gcs.MockClient)
		storage.On("OpenObject", mock.Anything, printPath).
			Return(io.NopCloser(bytes.NewReader(stl)), nil).Maybe()
		if storedGzip {
			storage.On("OpenRawObject", mock.Anything, printPath).
				Return(io.NopCloser(bytes.NewReader(zipped.Bytes())), "gzip", nil).Maybe()
		} else {
			storage.On("OpenRawObject", mock.Anything, printPath).
				Return(io.NopCloser(bytes.NewReader(stl)), "", nil).Maybe()
		}
		req := hardwareRequest(t, newAdminUser(), http.MethodGet, url, nil)
		if acceptGzip {
			req.Header.Set("Accept-Encoding", "gzip")
		}
		return executeRequest(req, printsRouter(app)).Result()
	}
	unzip := func(t *testing.T, res *http.Response) []byte {
		zr, err := gzip.NewReader(res.Body)
		if !assert.NoError(t, err) {
			return nil
		}
		body, _ := io.ReadAll(zr)
		return body
	}

	t.Run("a gzipped upload goes out as stored", func(t *testing.T) {
		res := download(t, "/admin/prints/job-1/file", true, true)
		assert.Equal(t, http.StatusOK, res.StatusCode)
		assert.Equal(t, "gzip", res.Header.Get("Content-Encoding"))
		assert.Contains(t, res.Header.Get("Content-Disposition"), `filename=mount.stl`)
		body, _ := io.ReadAll(res.Body)
		assert.Equal(t, zipped.Bytes(), body, "not zipped a second time")
	})

	t.Run("an upload stored plain goes out plain", func(t *testing.T) {
		res := download(t, "/admin/prints/job-1/file", true, false)
		assert.Empty(t, res.Header.Get("Content-Encoding"))
		body, _ := io.ReadAll(res.Body)
		assert.Equal(t, stl, body)
	})

	t.Run("the browser unzips it back to the exact file", func(t *testing.T) {
		res := download(t, "/admin/prints/job-1/file", true, true)
		assert.Equal(t, stl, unzip(t, res))
	})

	t.Run("plain for a client that doesn't take gzip", func(t *testing.T) {
		res := download(t, "/admin/prints/job-1/file", false, true)
		assert.Empty(t, res.Header.Get("Content-Encoding"))
		body, _ := io.ReadAll(res.Body)
		assert.Equal(t, stl, body)
	})

	t.Run("cached for good only under the current version", func(t *testing.T) {
		res := download(t, "/admin/prints/job-1/file?v="+version, false, false)
		assert.Equal(t, "private, max-age=31536000, immutable", res.Header.Get("Cache-Control"))
		res = download(t, "/admin/prints/job-1/file?v=old", false, false)
		assert.Equal(t, "private, no-store", res.Header.Get("Cache-Control"))
	})
}

func TestPrintPreview(t *testing.T) {
	var png bytes.Buffer
	_ = pngenc.Encode(&png, image.NewRGBA(image.Rect(0, 0, 4, 2)))
	previewPath := printPreviewPath(printPath)
	get := func(t *testing.T, user *store.User, stored []byte, err error) *http.Response {
		app := newTestApplication(t)
		app.store.Prints.(*storemock.MockPrintsStore).On("GetJob", mock.Anything, "job-1").
			Return(&store.PrintJob{ID: "job-1", FilePath: printPath,
				Members: []store.PrintJobMember{{UserID: "user-1"}}}, nil).Once()
		if err != nil {
			app.gcsClient.(*gcs.MockClient).On("OpenObject", mock.Anything, previewPath).Return(nil, err).Maybe()
		} else {
			app.gcsClient.(*gcs.MockClient).On("OpenObject", mock.Anything, previewPath).
				Return(io.NopCloser(bytes.NewReader(stored)), nil).Maybe()
		}
		req := hardwareRequest(t, user, http.MethodGet, "/prints/job-1/preview?v=0123456789abcdef0123456789abcdef", nil)
		return executeRequest(req, printsRouter(app)).Result()
	}

	t.Run("the team gets its print's picture", func(t *testing.T) {
		res := get(t, newTestUser(), png.Bytes(), nil)
		assert.Equal(t, http.StatusOK, res.StatusCode)
		assert.Equal(t, "image/png", res.Header.Get("Content-Type"))
		assert.Equal(t, "nosniff", res.Header.Get("X-Content-Type-Options"))
		assert.Equal(t, "private, max-age=31536000, immutable", res.Header.Get("Cache-Control"))
		body, _ := io.ReadAll(res.Body)
		assert.Equal(t, png.Bytes(), body)
	})

	t.Run("anything but a PNG is never served", func(t *testing.T) {
		res := get(t, newTestUser(), []byte("<html><script>alert(1)</script>"), nil)
		assert.Equal(t, http.StatusNotFound, res.StatusCode)
	})

	t.Run("a print without a picture is a 404", func(t *testing.T) {
		res := get(t, newTestUser(), nil, gcs.ErrObjectNotExist)
		assert.Equal(t, http.StatusNotFound, res.StatusCode)
	})

	t.Run("anyone else gets a 404", func(t *testing.T) {
		outsider := newTestUser()
		outsider.ID = "user-9"
		res := get(t, outsider, png.Bytes(), nil)
		assert.Equal(t, http.StatusNotFound, res.StatusCode)
	})

	// The print lists the team as it stands, so its picture must follow.
	teamJob := func(t *testing.T, callerTeam *store.Team) int {
		app := newTestApplication(t)
		team := "team-1"
		app.store.Prints.(*storemock.MockPrintsStore).On("GetJob", mock.Anything, "job-1").
			Return(&store.PrintJob{ID: "job-1", FilePath: printPath, TeamID: &team,
				Members: []store.PrintJobMember{{UserID: "user-1"}}}, nil).Once()
		if callerTeam == nil {
			app.store.Teams.(*storemock.MockTeamsStore).On("GetForUser", mock.Anything, "user-9").Return(nil, store.ErrNotFound).Once()
		} else {
			app.store.Teams.(*storemock.MockTeamsStore).On("GetForUser", mock.Anything, "user-9").Return(callerTeam, nil).Once()
		}
		app.gcsClient.(*gcs.MockClient).On("OpenObject", mock.Anything, previewPath).
			Return(io.NopCloser(bytes.NewReader(png.Bytes())), nil).Maybe()
		late := newTestUser()
		late.ID = "user-9"
		req := hardwareRequest(t, late, http.MethodGet, "/prints/job-1/preview?v=0123456789abcdef0123456789abcdef", nil)
		return executeRequest(req, printsRouter(app)).Code
	}

	t.Run("someone who joined the team later gets it", func(t *testing.T) {
		assert.Equal(t, http.StatusOK, teamJob(t, testTeam("team-1", "user-1", "user-9")))
	})

	t.Run("someone on another team or none gets a 404", func(t *testing.T) {
		assert.Equal(t, http.StatusNotFound, teamJob(t, testTeam("team-2", "user-9")))
		assert.Equal(t, http.StatusNotFound, teamJob(t, nil))
	})
}

func TestEstimatePrintStarts(t *testing.T) {
	now := time.Date(2026, 11, 7, 20, 0, 0, 0, time.UTC)
	ninety := 90

	t.Run("each print takes the first printer to come free", func(t *testing.T) {
		clock := store.PrintQueueClock{
			// Started an hour ago with a 90-minute estimate: off in 30 minutes.
			Running:      []store.PrintRun{{StartedAt: now.Add(-time.Hour), EstMinutes: &ninety}},
			IdlePrinters: 1,
			AvgMinutes:   60,
		}
		got := estimatePrintStarts(now, clock, 3)
		assert.Equal(t, []time.Time{now, now.Add(30 * time.Minute), now.Add(60 * time.Minute)}, got)
	})

	t.Run("an overdue print could come off any minute", func(t *testing.T) {
		clock := store.PrintQueueClock{
			Running:    []store.PrintRun{{StartedAt: now.Add(-3 * time.Hour), EstMinutes: &ninety}},
			AvgMinutes: 45,
		}
		got := estimatePrintStarts(now, clock, 2)
		assert.Equal(t, []time.Time{now, now.Add(45 * time.Minute)}, got)
	})

	t.Run("an hour a print before the desk has estimated any", func(t *testing.T) {
		clock := store.PrintQueueClock{IdlePrinters: 1}
		got := estimatePrintStarts(now, clock, 2)
		assert.Equal(t, []time.Time{now, now.Add(time.Hour)}, got)
	})

	t.Run("no estimate with every printer down", func(t *testing.T) {
		assert.Nil(t, estimatePrintStarts(now, store.PrintQueueClock{AvgMinutes: 60}, 2))
	})
}
