package main

import (
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPersonCodeSignature(t *testing.T) {
	key := []byte("test-scan-code-key")
	sig := signPersonCode(key, "user-1")

	assert.Len(t, sig, 16)
	assert.True(t, validPersonCode(key, "user-1", sig))

	tests := []struct {
		name   string
		key    []byte
		userID string
		sig    string
	}{
		{"another user's signature", key, "user-2", sig},
		{"missing signature", key, "user-1", ""},
		{"altered signature", key, "user-1", "A" + sig[1:]},
		{"signed with another secret", []byte("other-secret"), "user-1", sig},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.False(t, validPersonCode(tt.key, tt.userID, tt.sig))
		})
	}
}

func TestPersonCode(t *testing.T) {
	app := newTestApplication(t)
	app.config.frontendURL = "https://harp.example.com/"

	code, err := url.Parse(app.personCode("user-1"))
	require.NoError(t, err)

	assert.Equal(t, "harp.example.com", code.Host)
	assert.Equal(t, "/u/user-1", code.Path)
	assert.True(t, validPersonCode(app.config.auth.scanCodeKey, "user-1", code.Query().Get("k")))
}
