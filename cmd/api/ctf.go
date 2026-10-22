package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/hackutd/harp/internal/store"
)

const ctfLookupTimeout = 3 * time.Second

// CTFAPIKeyMiddleware authenticates only the CTF backend. An unset secret
// disables access without preventing the rest of HARP from starting.
func (app *application) CTFAPIKeyMiddleware(next http.Handler) http.Handler {
	secret := app.config.auth.ctfSharedSecret
	expected := sha256.Sum256([]byte(secret))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		key := r.Header.Get("X-CTF-API-Key")
		actual := sha256.Sum256([]byte(key))
		if strings.TrimSpace(secret) == "" || key == "" || subtle.ConstantTimeCompare(actual[:], expected[:]) != 1 {
			_ = writeJSONError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ctfCheckInHandler returns the CTF contract directly, without HARP's data
// envelope. It only reads attendance; it never creates a check-in scan.
//
//	@Summary		Check CTF participant check-in (CTF)
//	@Description	Reports whether an email has a recorded check-in scan. Server to server, for the hackathon CTF backend. Responses have no data envelope.
//	@Tags			ctf
//	@Accept			json
//	@Produce		json
//	@Param			X-CTF-API-Key	header		string					true	"CTF API key (HARP_SHARED_SECRET)"
//	@Param			payload			body		object{email=string}	true	"Participant email"
//	@Success		200				{object}	object{checked_in=bool}
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		429				{object}	object{error=string}
//	@Failure		503				{object}	object{error=string}
//	@Router			/ctf/check-in [post]
func (app *application) ctfCheckInHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	// This request contains only an email. Bound it before decoding, and
	// require exactly one JSON object rather than accepting trailing data.
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		_ = writeJSONError(w, http.StatusBadRequest, "invalid_email")
		return
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		_ = writeJSONError(w, http.StatusBadRequest, "invalid_email")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if err := Validate.Var(req.Email, "required,email"); err != nil {
		_ = writeJSONError(w, http.StatusBadRequest, "invalid_email")
		return
	}

	// Share one deadline across all lookups, leaving time for the response
	// before the CTF adapter's five-second timeout.
	ctx, cancel := context.WithTimeout(r.Context(), ctfLookupTimeout)
	defer cancel()
	checkedIn, err := app.ctfCheckedIn(ctx, req.Email)
	if err != nil {
		// Database errors can contain participant information. Keep them out
		// of logs and responses; the access log records status and latency.
		app.requestLogger(r).Errorw("CTF check-in lookup failed")
		_ = writeJSONError(w, http.StatusServiceUnavailable, "service_unavailable")
		return
	}
	if err := writeJSON(w, http.StatusOK, struct {
		CheckedIn bool `json:"checked_in"`
	}{CheckedIn: checkedIn}); err != nil {
		app.requestLogger(r).Warnw("failed to write CTF check-in response")
	}
}

func (app *application) ctfCheckedIn(ctx context.Context, email string) (bool, error) {
	// users.email is CITEXT, preserving HARP's case-insensitive identity lookup.
	user, err := app.store.Users.GetByEmail(ctx, email)
	if errors.Is(err, store.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	scanTypes, err := app.store.Settings.GetScanTypes(ctx)
	if err != nil {
		return false, err
	}
	var checkInTypes []string
	for _, st := range scanTypes {
		// Inactive types still represent real past check-ins, as they do
		// in HARP's scanner and attendance reports.
		if st.Category == store.ScanCategoryCheckIn && strings.TrimSpace(st.Name) != "" {
			checkInTypes = append(checkInTypes, st.Name)
		}
	}
	if len(checkInTypes) == 0 {
		return false, errors.New("check-in scan types are not configured")
	}
	return app.store.Scans.HasCheckIn(ctx, user.ID, checkInTypes)
}
