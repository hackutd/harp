package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strings"
)

// A person's QR links to their directory card and carries a signature of
// their user ID, so staff scanners only accept codes HARP issued: anyone can
// read a user ID off the directory, but only the server can sign it.

// devScanCodeSecret signs codes in local development when SCAN_CODE_SECRET is
// unset. Every other environment must set its own.
const devScanCodeSecret = "harp-development-scan-code-secret"

// personCodeSigBytes is how much of the HMAC a code carries: 96 bits, which
// keeps the QR small and can't be guessed one scan at a time.
const personCodeSigBytes = 12

func signPersonCode(key []byte, userID string) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(userID))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil)[:personCodeSigBytes])
}

func validPersonCode(key []byte, userID, sig string) bool {
	if sig == "" {
		return false
	}
	return hmac.Equal([]byte(sig), []byte(signPersonCode(key, userID)))
}

// personCode is the text a person's QR encodes. The portal builds the same
// link from the scanKey on /auth/me.
func (app *application) personCode(userID string) string {
	return strings.TrimRight(app.config.frontendURL, "/") + "/u/" + userID + "?k=" + signPersonCode(app.config.auth.scanCodeKey, userID)
}
