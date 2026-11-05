package mailer

import (
	"errors"
	"strings"
	"testing"
)

// testSender records what it would deliver instead of sending it.
func testSender(templates TemplateFunc) (*sender, *[]message) {
	var sent []message
	s := &sender{
		identity:  newIdentity("team@example.com", "HackUTD", "HackUTD 2026"),
		portalURL: "https://portal.test",
		templates: templates,
		deliver: func(m message) error {
			sent = append(sent, m)
			return nil
		},
	}
	return s, &sent
}

func TestSavedTemplateReplacesBuiltin(t *testing.T) {
	saved := &Template{
		Subject:  "{{.Name}}, you're in",
		HTML:     "<p>Hi {{.Name}}, welcome to {{.HackathonName}}. Love, {{.From}}</p>",
		FromName: "The Organizers",
		ReplyTo:  "hello@example.com",
	}
	s, sent := testSender(func(key string) (*Template, error) {
		if key == KeyDecisionAccepted {
			return saved, nil
		}
		return nil, nil
	})

	if err := s.SendDecisionEmail("ada@example.com", "Ada", DecisionAccepted); err != nil {
		t.Fatal(err)
	}
	got := (*sent)[0]
	if got.subject != "Ada, you're in" {
		t.Errorf("subject = %q", got.subject)
	}
	if got.html != "<p>Hi Ada, welcome to HackUTD 2026. Love, The Organizers</p>" {
		t.Errorf("html = %q", got.html)
	}
	if got.from.FromName != "The Organizers" || got.from.FromEmail != "team@example.com" || got.replyTo != "hello@example.com" {
		t.Errorf("sender = %+v, reply-to %q", got.from, got.replyTo)
	}
	if got.usesBrandImage() {
		t.Error("banner attached to an email that doesn't show it")
	}

	// Unsaved emails keep their built-in, banner included, and reply to the
	// hackathon's contact email.
	s.SetIdentityResolver(func() Identity { return Identity{ReplyTo: "contact@example.com"} })
	if err := s.SendDecisionEmail("hal@example.com", "Hal", DecisionRejected); err != nil {
		t.Fatal(err)
	}
	if got := (*sent)[1]; got.subject != "Your HackUTD 2026 application" || !got.usesBrandImage() || got.replyTo != "contact@example.com" {
		t.Errorf("built-in rejected email: subject %q, banner %v, reply-to %q", got.subject, got.usesBrandImage(), got.replyTo)
	}
}

func TestBrokenTemplates(t *testing.T) {
	broken := &Template{Subject: "Hi", HTML: "{{.Nope}}"}

	t.Run("sign-in falls back to the built-in", func(t *testing.T) {
		for _, lookup := range []TemplateFunc{
			func(string) (*Template, error) { return broken, nil },
			func(string) (*Template, error) { return nil, errors.New("db down") },
		} {
			s, sent := testSender(lookup)
			if err := s.SendMagicLinkEmail("ada@example.com", "https://portal.test/auth/verify?token=t", 0); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains((*sent)[0].html, "https://portal.test/auth/verify?token=t") {
				t.Error("fallback email lost the sign-in link")
			}
		}
	})

	t.Run("other emails fail instead of sending the wrong copy", func(t *testing.T) {
		s, sent := testSender(func(string) (*Template, error) { return broken, nil })
		if err := s.SendDecisionsReleasedEmail("ada@example.com", "Ada"); err == nil {
			t.Error("expected a render error")
		}
		s.templates = func(string) (*Template, error) { return nil, errors.New("db down") }
		if err := s.SendDecisionsReleasedEmail("ada@example.com", "Ada"); err == nil {
			t.Error("expected a lookup error")
		}
		if len(*sent) != 0 {
			t.Errorf("delivered %d emails", len(*sent))
		}
	})
}

func TestQRAttachment(t *testing.T) {
	s, sent := testSender(nil)
	if err := s.SendQREmail("ada@example.com", "Ada", "https://harp.example/u/user-1?k=sig"); err != nil {
		t.Fatal(err)
	}
	if a := (*sent)[0].attachments; len(a) != 1 || a[0].ContentType != "image/png" {
		t.Errorf("attachments = %+v", a)
	}

	// A template's own files go out alongside the QR code.
	pdf := Attachment{Filename: "Travel.pdf", ContentType: "application/pdf", Content: []byte("%PDF")}
	tmpl := Template{Subject: "s", HTML: "h", AttachQR: true, Attachments: []Attachment{pdf}}
	if err := s.SendTemplate("ada@example.com", "Ada", tmpl, TemplateData{QRCode: "https://harp.example/u/user-1?k=sig"}); err != nil {
		t.Fatal(err)
	}
	if a := (*sent)[1].attachments; len(a) != 2 || a[0].Filename != "Travel.pdf" || a[1].ContentType != "image/png" {
		t.Errorf("attachments = %+v", a)
	}
	// A user ID alone would make an unsigned code that scanners refuse.
	if err := s.SendTemplate("ada@example.com", "Ada", Template{Subject: "s", HTML: "h", AttachQR: true}, TemplateData{UserID: "user-1"}); err == nil {
		t.Error("a QR code needs its signed link")
	}
}

func TestCheck(t *testing.T) {
	sample := SampleData("user-1", "ada@example.com")
	tests := []struct {
		name    string
		key     string
		tmpl    Template
		wantErr bool
	}{
		{"sign-in without the link", KeyMagicLink, Template{Subject: "s", HTML: "<p>{{.Email}}</p>"}, true},
		{"sign-in with the link", KeyMagicLink, Template{Subject: "s", HTML: `<a href="{{.MagicLink}}">Sign in</a>`}, false},
		{"QR email without the QR", KeyQR, Template{Subject: "s", HTML: "h"}, true},
		{"walk-in with a QR", KeyWalkInQueued, Template{Subject: "s", HTML: "h", AttachQR: true}, true},
		{"decision with a QR", KeyDecisionAccepted, Template{Subject: "s", HTML: "h", AttachQR: true}, false},
		{"campaign", "a-campaign", Template{Subject: "s", HTML: "h", AttachQR: true}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, html, err := Render(tt.tmpl, sample)
			if err != nil {
				t.Fatal(err)
			}
			if err := Check(tt.key, tt.tmpl, html); (err != nil) != tt.wantErr {
				t.Errorf("Check() = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}

	// Every built-in passes its own rules.
	for _, b := range append(Builtins, Builtin{Key: "campaign", Default: CampaignStarter}) {
		_, html, err := Render(b.Default, sample)
		if err != nil {
			t.Fatalf("%s: %v", b.Key, err)
		}
		if err := Check(b.Key, b.Default, html); err != nil {
			t.Errorf("%s: %v", b.Key, err)
		}
	}
}
