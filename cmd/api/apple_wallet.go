package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/hackutd/harp/internal/applewallet"
	"github.com/hackutd/harp/internal/slug"
	"github.com/hackutd/harp/internal/store"
)

const appleWalletPassMIMEType = "application/vnd.apple.pkpass"

// defaultAppleWalletPassFilename is used until a super admin names the event,
// and whenever that name has no ASCII characters to build a filename from.
const defaultAppleWalletPassFilename = "hacker-pass.pkpass"

// appleWalletPassFilename names the download after the configured event, so a
// hacker ends up with a pass named after their own event rather than a file named
// after whoever happens to run the upstream project.
//
// Content-Disposition filenames must be ASCII (RFC 6266) and the slug is
// Unicode-aware, hence the extra pass.
func appleWalletPassFilename(hackathonName string) string {
	name := slug.ASCII(slug.Hackathon(hackathonName))
	if name == "" || name == slug.UnconfiguredHackathon {
		return defaultAppleWalletPassFilename
	}
	return name + "-hacker-pass.pkpass"
}

type appleWalletConfig struct {
	enabled               bool
	passTypeIdentifier    string
	teamIdentifier        string
	organizationName      string
	description           string
	certificateBase64     string
	privateKeyBase64      string
	wwdrCertificateBase64 string
	iconPath              string
}

type appleWalletPassGenerator interface {
	Generate(holder applewallet.Holder) ([]byte, error)
}

type appleWalletStatusResponse struct {
	Available bool `json:"available"`
}

func newAppleWalletPassGenerator(config appleWalletConfig) (appleWalletPassGenerator, error) {
	if !config.enabled {
		return nil, nil
	}

	certificate, err := decodeAppleWalletSecret(
		"APPLE_WALLET_CERTIFICATE_BASE64",
		config.certificateBase64,
	)
	if err != nil {
		return nil, err
	}
	privateKey, err := decodeAppleWalletSecret(
		"APPLE_WALLET_PRIVATE_KEY_BASE64",
		config.privateKeyBase64,
	)
	if err != nil {
		return nil, err
	}
	wwdrCertificate, err := decodeAppleWalletSecret(
		"APPLE_WALLET_WWDR_CERTIFICATE_BASE64",
		config.wwdrCertificateBase64,
	)
	if err != nil {
		return nil, err
	}

	icon, err := os.ReadFile(config.iconPath)
	if err != nil {
		return nil, fmt.Errorf("read Apple Wallet icon: %w", err)
	}

	generator, err := applewallet.New(applewallet.Config{
		PassTypeIdentifier: config.passTypeIdentifier,
		TeamIdentifier:     config.teamIdentifier,
		OrganizationName:   config.organizationName,
		Description:        config.description,
		Certificate:        certificate,
		PrivateKey:         privateKey,
		WWDRCertificate:    wwdrCertificate,
		Icon:               icon,
	})
	if err != nil {
		return nil, fmt.Errorf("configure Apple Wallet passes: %w", err)
	}

	return generator, nil
}

func decodeAppleWalletSecret(name, value string) ([]byte, error) {
	if value == "" {
		return nil, fmt.Errorf("%s is required when Apple Wallet is enabled", name)
	}

	decoded, err := base64.StdEncoding.DecodeString(value)
	if err != nil {
		return nil, fmt.Errorf("decode %s: %w", name, err)
	}
	return decoded, nil
}

// shortcut: hardcoded venue, mirrors DESTINATION in the portal's ticket.ts;
// move both to the hackathon config once it has one.
const (
	passVenue       = "ECSW, UT Dallas"
	passDestination = "UTD - Engineering and Computer Science West Building"
)

// passTicketCode is the ticket number the acceptance ticket prints: the
// application ID's first six hex digits (ticketCode in the portal's ticket.ts).
func passTicketCode(applicationID string) string {
	code := strings.ToUpper(strings.ReplaceAll(applicationID, "-", ""))
	if len(code) > 6 {
		code = code[:6]
	}
	return code
}

// passDate prints the event dates the way the acceptance ticket does
// ("November 15-16", ticketDate in the portal's ticket.ts), or "" when unset.
func passDate(dateRange store.HackathonDateRange) string {
	if dateRange.StartDate == nil {
		return ""
	}
	start, err := time.Parse(time.DateOnly, *dateRange.StartDate)
	if err != nil {
		return ""
	}
	var end time.Time
	if dateRange.EndDate != nil {
		end, _ = time.Parse(time.DateOnly, *dateRange.EndDate)
	}
	switch {
	case !end.After(start):
		return start.Format("January 2")
	case start.Year() == end.Year() && start.Month() == end.Month():
		return start.Format("January 2") + "-" + end.Format("2")
	default:
		return start.Format("January 2") + " - " + end.Format("January 2")
	}
}

// getAppleWalletStatusHandler reports whether this deployment can issue passes.
func (app *application) getAppleWalletStatusHandler(w http.ResponseWriter, r *http.Request) {
	if err := app.jsonResponse(w, http.StatusOK, appleWalletStatusResponse{
		Available: app.appleWalletPasses != nil,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getAppleWalletPassHandler returns a signed pass containing the current
// hacker's QR code.
//
//	@Summary		Download my Apple Wallet pass
//	@Description	Returns a signed Apple Wallet pass containing the authenticated hacker's QR code
//	@Tags			hackers
//	@Produce		application/vnd.apple.pkpass
//	@Success		200	{file}		binary
//	@Failure		401	{object}	object{error=string}
//	@Failure		503	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/wallet/apple-pass [get]
func (app *application) getAppleWalletPassHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if app.appleWalletPasses == nil {
		if err := writeJSONError(w, http.StatusServiceUnavailable, "Apple Wallet passes are not available"); err != nil {
			app.internalServerError(w, r, err)
		}
		return
	}

	holder := applewallet.Holder{
		UserID: user.ID,
		Email:  user.Email,
		Name:   passFallbackName(user.Email),
		Code:   app.personCode(user.ID),
	}
	ctx, cancel := context.WithTimeout(r.Context(), store.QueryTimeoutDuration)
	defer cancel()
	// The ticket details only dress the pass up, so a failed read leaves them
	// off rather than costing the hacker the pass.
	a, err := app.store.Application.GetByUserID(ctx, user.ID)
	switch {
	case err == nil:
		if name := hackerName(a); name != "" {
			holder.Name = name
		}
		holder.Ticket = passTicketCode(a.ID)
		holder.Venue = passVenue
		holder.Destination = passDestination
		if a.MealGroup != nil {
			holder.Group = *a.MealGroup
		}
	case !errors.Is(err, store.ErrNotFound):
		app.requestLogger(r).Warnw("failed to read application for wallet pass", "error", err)
	}
	if dateRange, err := app.store.Settings.GetHackathonDateRange(ctx); err == nil {
		holder.Date = passDate(dateRange)
	} else {
		app.requestLogger(r).Warnw("failed to read event dates for wallet pass", "error", err)
	}

	pass, err := app.appleWalletPasses.Generate(holder)
	if err != nil {
		app.internalServerError(w, r, fmt.Errorf("generate Apple Wallet pass: %w", err))
		return
	}

	// The pass is already signed and valid at this point, so a failure to read
	// the event name only costs us a nicer filename — never the download.
	hackathonName, err := app.store.Settings.GetHackathonName(r.Context())
	if err != nil {
		app.requestLogger(r).Warnw("failed to read hackathon name for pass filename", "error", err)
	}

	w.Header().Set("Content-Type", appleWalletPassMIMEType)
	w.Header().Set("Content-Disposition",
		fmt.Sprintf("attachment; filename=%q", appleWalletPassFilename(hackathonName)))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(pass)))
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(pass); err != nil {
		app.requestLogger(r).Errorw("failed to write Apple Wallet pass", "user_id", user.ID, "error", err)
	}
}

// passFallbackName names a pass whose holder has no application name (staff,
// mostly): the part of the email before the @.
func passFallbackName(email string) string {
	name, _, _ := strings.Cut(email, "@")
	return strings.TrimSpace(name)
}
