package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hackutd/harp/internal/applewallet"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/mock"
	"go.uber.org/zap"
)

type fakeAppleWalletPassGenerator struct {
	pass   []byte
	err    error
	holder applewallet.Holder
}

func (f *fakeAppleWalletPassGenerator) Generate(holder applewallet.Holder) ([]byte, error) {
	f.holder = holder
	return f.pass, f.err
}

// expectPassDetails stubs the reads behind the pass's name, group and dates.
func expectPassDetails(app *application, appErr, datesErr error) {
	start, end := "2026-11-15", "2026-11-16"
	var a *store.Application
	if appErr == nil {
		group := "B"
		a = &store.Application{
			ID:        "3f9a2c7e-1b2d-4e5f-8a9b-0c1d2e3f4a5b",
			Responses: json.RawMessage(`{"first_name":"Ada","last_name":"Lovelace"}`),
			MealGroup: &group,
		}
	}
	app.store.Application.(*storemock.MockApplicationStore).
		On("GetByUserID", mock.Anything, "user-1").Return(a, appErr).Once()
	app.store.Settings.(*storemock.MockSettingsStore).
		On("GetHackathonDateRange", mock.Anything).
		Return(store.HackathonDateRange{StartDate: &start, EndDate: &end}, datesErr).Once()
}

func TestGetAppleWalletStatusHandler(t *testing.T) {
	t.Run("unavailable", func(t *testing.T) {
		app := &application{logger: zap.NewNop().Sugar()}
		response := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass/status", nil)

		app.getAppleWalletStatusHandler(response, request)

		checkResponseCode(t, http.StatusOK, response.Code)
		if response.Body.String() != "{\"data\":{\"available\":false}}\n" {
			t.Errorf("body = %q", response.Body.String())
		}
	})

	t.Run("available", func(t *testing.T) {
		app := &application{
			logger:            zap.NewNop().Sugar(),
			appleWalletPasses: &fakeAppleWalletPassGenerator{},
		}
		response := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass/status", nil)

		app.getAppleWalletStatusHandler(response, request)

		checkResponseCode(t, http.StatusOK, response.Code)
		if response.Body.String() != "{\"data\":{\"available\":true}}\n" {
			t.Errorf("body = %q", response.Body.String())
		}
	})
}

func TestGetAppleWalletPassHandler(t *testing.T) {
	generator := &fakeAppleWalletPassGenerator{pass: []byte("signed pass")}
	app := &application{
		logger:            zap.NewNop().Sugar(),
		store:             storemock.New(),
		appleWalletPasses: generator,
	}
	expectPassDetails(app, nil, nil)
	mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
	mockSettings.On("GetHackathonName", mock.Anything).Return("HackUTD 2026", nil).Once()

	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass", nil)
	request = setUserContext(request, newTestUser())

	app.getAppleWalletPassHandler(response, request)

	checkResponseCode(t, http.StatusOK, response.Code)
	if response.Header().Get("Content-Type") != appleWalletPassMIMEType {
		t.Errorf("Content-Type = %q", response.Header().Get("Content-Type"))
	}
	wantDisposition := `attachment; filename="hackutd-2026-hacker-pass.pkpass"`
	if response.Header().Get("Content-Disposition") != wantDisposition {
		t.Errorf("Content-Disposition = %q, want %q",
			response.Header().Get("Content-Disposition"), wantDisposition)
	}
	if response.Header().Get("Cache-Control") != "private, no-store" {
		t.Errorf("Cache-Control = %q", response.Header().Get("Cache-Control"))
	}
	if response.Body.String() != "signed pass" {
		t.Errorf("body = %q", response.Body.String())
	}
	want := applewallet.Holder{
		UserID:      "user-1",
		Email:       "hacker@test.com",
		Code:        app.personCode("user-1"),
		Name:        "Ada Lovelace",
		Group:       "B",
		Date:        "November 15-16",
		Ticket:      "3F9A2C",
		Venue:       passVenue,
		Destination: passDestination,
	}
	if generator.holder != want {
		t.Errorf("Generate() holder = %#v, want %#v", generator.holder, want)
	}
	mockSettings.AssertExpectations(t)
	app.store.Application.(*storemock.MockApplicationStore).AssertExpectations(t)
}

// The name, group and dates only dress the pass up: failed reads leave them
// off and still serve it.
func TestGetAppleWalletPassHandlerServesPassWhenDetailsFail(t *testing.T) {
	generator := &fakeAppleWalletPassGenerator{pass: []byte("signed pass")}
	app := &application{
		logger:            zap.NewNop().Sugar(),
		store:             storemock.New(),
		appleWalletPasses: generator,
	}
	expectPassDetails(app, errors.New("db down"), errors.New("db down"))
	app.store.Settings.(*storemock.MockSettingsStore).
		On("GetHackathonName", mock.Anything).Return("HackUTD 2026", nil).Once()

	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass", nil)
	request = setUserContext(request, newTestUser())

	app.getAppleWalletPassHandler(response, request)

	checkResponseCode(t, http.StatusOK, response.Code)
	if h := generator.holder; h.Name != "hacker" || h.Group != "" || h.Date != "" || h.Ticket != "" || h.Code == "" {
		t.Errorf("Generate() holder = %#v, want the QR with only the email's name", h)
	}
}

func TestPassFallbackName(t *testing.T) {
	tests := map[string]string{
		"baecal000@gmail.com": "baecal000",
		" ada@utdallas.edu ":  "ada",
		"nobody":              "nobody",
		"":                    "",
	}
	for email, want := range tests {
		if got := passFallbackName(email); got != want {
			t.Errorf("passFallbackName(%q) = %q, want %q", email, got, want)
		}
	}
}

func TestPassDate(t *testing.T) {
	tests := map[string]struct {
		start, end string
		want       string
	}{
		"same month":  {"2026-11-15", "2026-11-16", "November 15-16"},
		"two months":  {"2026-11-30", "2026-12-01", "November 30 - December 1"},
		"one day":     {"2026-11-15", "2026-11-15", "November 15"},
		"end first":   {"2026-11-16", "2026-11-15", "November 16"},
		"no end":      {"2026-11-15", "soon", "November 15"},
		"unparseable": {"soon", "2026-11-16", ""},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			got := passDate(store.HackathonDateRange{StartDate: &tt.start, EndDate: &tt.end})
			if got != tt.want {
				t.Errorf("passDate(%q, %q) = %q, want %q", tt.start, tt.end, got, tt.want)
			}
		})
	}
	if got := passDate(store.HackathonDateRange{}); got != "" {
		t.Errorf("passDate(unset) = %q, want empty", got)
	}
}

func TestPassTicketCode(t *testing.T) {
	if got := passTicketCode("3f9a2c7e-1b2d-4e5f-8a9b-0c1d2e3f4a5b"); got != "3F9A2C" {
		t.Errorf("passTicketCode() = %q, want 3F9A2C", got)
	}
	if got := passTicketCode("ab"); got != "AB" {
		t.Errorf("passTicketCode(short) = %q, want AB", got)
	}
}

// A settings read failure must not cost the hacker their pass — the pass is
// already signed by then, so only the filename degrades.
func TestGetAppleWalletPassHandlerServesPassWhenSettingsFail(t *testing.T) {
	app := &application{
		logger:            zap.NewNop().Sugar(),
		store:             storemock.New(),
		appleWalletPasses: &fakeAppleWalletPassGenerator{pass: []byte("signed pass")},
	}
	expectPassDetails(app, nil, nil)
	mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
	mockSettings.On("GetHackathonName", mock.Anything).Return("", errors.New("db down")).Once()

	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass", nil)
	request = setUserContext(request, newTestUser())

	app.getAppleWalletPassHandler(response, request)

	checkResponseCode(t, http.StatusOK, response.Code)
	wantDisposition := `attachment; filename="` + defaultAppleWalletPassFilename + `"`
	if response.Header().Get("Content-Disposition") != wantDisposition {
		t.Errorf("Content-Disposition = %q, want %q",
			response.Header().Get("Content-Disposition"), wantDisposition)
	}
	if response.Body.String() != "signed pass" {
		t.Errorf("body = %q", response.Body.String())
	}
	mockSettings.AssertExpectations(t)
}

func TestAppleWalletPassFilename(t *testing.T) {
	tests := map[string]struct {
		hackathonName string
		want          string
	}{
		"name and year":   {hackathonName: "HackUTD 2027", want: "hackutd-2027-hacker-pass.pkpass"},
		"another school":  {hackathonName: "Pearl Hacks 2027", want: "pearl-hacks-2027-hacker-pass.pkpass"},
		"accents shed":    {hackathonName: "Hackatón México", want: "hackatn-mxico-hacker-pass.pkpass"},
		"unset":           {hackathonName: "", want: defaultAppleWalletPassFilename},
		"no ascii at all": {hackathonName: "日本ハッカソン", want: defaultAppleWalletPassFilename},
	}

	for testName, tt := range tests {
		t.Run(testName, func(t *testing.T) {
			if got := appleWalletPassFilename(tt.hackathonName); got != tt.want {
				t.Errorf("appleWalletPassFilename(%q) = %q, want %q", tt.hackathonName, got, tt.want)
			}
		})
	}
}

func TestGetAppleWalletPassHandlerUnavailable(t *testing.T) {
	app := &application{logger: zap.NewNop().Sugar()}
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass", nil)
	request = setUserContext(request, newTestUser())

	app.getAppleWalletPassHandler(response, request)

	checkResponseCode(t, http.StatusServiceUnavailable, response.Code)
}

func TestGetAppleWalletPassHandlerGenerationFailure(t *testing.T) {
	app := &application{
		logger: zap.NewNop().Sugar(),
		store:  storemock.New(),
		appleWalletPasses: &fakeAppleWalletPassGenerator{
			err: errors.New("signing failed"),
		},
	}
	expectPassDetails(app, nil, nil)
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/wallet/apple-pass", nil)
	request = setUserContext(request, newTestUser())

	app.getAppleWalletPassHandler(response, request)

	checkResponseCode(t, http.StatusInternalServerError, response.Code)
}
