package mailer

import (
	"strings"
	"testing"
)

func TestUnsubscribeFooter(t *testing.T) {
	s, sent := testSender(nil)
	s.unsubscribeURL = UnsubscribeTag
	page := "<html><body><p>Hi {{.Name}}</p></body></html>"

	send := func(tmpl Template) string {
		t.Helper()
		if err := s.SendTemplate("ada@example.com", "Ada", tmpl, TemplateData{Name: "Ada"}); err != nil {
			t.Fatal(err)
		}
		return (*sent)[len(*sent)-1].html
	}

	html := send(Template{Subject: "Hi", HTML: page, Unsubscribe: true})
	if strings.Count(html, UnsubscribeTag) != 1 || !strings.HasSuffix(html, "</p>\n</body></html>") {
		t.Errorf("custom email should get one unsubscribe line before </body>: %q", html)
	}
	if !strings.Contains(html, "updates from HackUTD 2026?") {
		t.Errorf("footer should name the hackathon: %q", html)
	}

	// A template that places the link itself keeps it where it is.
	own := `<html><body><a href="` + UnsubscribeTag + `">Leave</a></body></html>`
	if html := send(Template{Subject: "Hi", HTML: own, Unsubscribe: true}); strings.Count(html, UnsubscribeTag) != 1 {
		t.Errorf("link added twice: %q", html)
	}

	if html := send(Template{Subject: "Hi", HTML: page}); strings.Contains(html, UnsubscribeTag) {
		t.Errorf("built-in email got an unsubscribe link: %q", html)
	}

	// Without an unsubscribe list the email goes out as written.
	s.unsubscribeURL = ""
	if html := send(Template{Subject: "Hi", HTML: page, Unsubscribe: true}); strings.Contains(html, UnsubscribeTag) {
		t.Errorf("unsubscribe link without a list: %q", html)
	}
}

func TestWithUnsubscribeFooterWithoutBody(t *testing.T) {
	got := withUnsubscribeFooter("<p>Hi</p>", UnsubscribeTag, "<Hack>")
	if !strings.HasPrefix(got, "<p>Hi</p><p") || !strings.Contains(got, "&lt;Hack&gt;") {
		t.Errorf("footer = %q", got)
	}
}

func TestSendGridUnsubscribeSettings(t *testing.T) {
	m := NewSendGrid(SendGridConfig{APIKey: "key", UnsubscribeGroupID: 42}, "team@example.com", "", "HackUTD", "https://portal.test")

	custom := m.build(message{toEmail: "ada@example.com", unsubscribe: true})
	if custom.Asm == nil || custom.Asm.GroupID != 42 || custom.MailSettings != nil {
		t.Errorf("custom email: asm %+v, mail settings %+v", custom.Asm, custom.MailSettings)
	}

	// Sign-in and decision emails skip the global unsubscribe list.
	builtin := m.build(message{toEmail: "ada@example.com"})
	if builtin.Asm != nil || builtin.MailSettings == nil || builtin.MailSettings.BypassUnsubscribeManagement == nil ||
		!*builtin.MailSettings.BypassUnsubscribeManagement.Enable {
		t.Errorf("built-in email: asm %+v, mail settings %+v", builtin.Asm, builtin.MailSettings)
	}

	// With no group configured a custom email has no link and honors global
	// unsubscribes.
	plain := NewSendGrid(SendGridConfig{APIKey: "key"}, "team@example.com", "", "HackUTD", "https://portal.test")
	if plain.unsubscribeURL != "" {
		t.Errorf("unsubscribe URL without a group: %q", plain.unsubscribeURL)
	}
	if got := plain.build(message{toEmail: "ada@example.com", unsubscribe: true}); got.Asm != nil || got.MailSettings != nil {
		t.Errorf("custom email without a group: asm %+v, mail settings %+v", got.Asm, got.MailSettings)
	}
}
