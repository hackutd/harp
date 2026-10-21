package mailer

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestRenderPreviews writes each template to $EMAIL_PREVIEW_DIR for manual
// inspection. Skipped unless the env var is set.
func TestRenderPreviews(t *testing.T) {
	dir := os.Getenv("EMAIL_PREVIEW_DIR")
	if dir == "" {
		t.Skip("EMAIL_PREVIEW_DIR not set")
	}
	if err := os.WriteFile(filepath.Join(dir, brandImageContentID), brandImage, 0o644); err != nil {
		t.Fatal(err)
	}

	data := SampleData("sample-user", "hacker@example.com")
	data.HackathonName, data.PortalURL, data.From = "HackUTD 2026", "https://portal.test", "HackUTD"
	for _, b := range Builtins {
		name := b.Key
		out, err := renderTemplate(name, data)
		if err != nil {
			t.Fatal(err)
		}
		out = strings.ReplaceAll(out, "cid:"+brandImageContentID, brandImageContentID)
		if err := os.WriteFile(filepath.Join(dir, name+".html"), []byte(out), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
