package mailer

import (
	"bytes"
	"fmt"

	mail "github.com/wneessen/go-mail"
)

type SMTPMailer struct {
	sender
	client *mail.Client
}

func NewSMTP(host string, port int, username, password, fromEmail, fromName, hackathonName, portalURL string) (*SMTPMailer, error) {
	if port == 0 {
		port = 587
	}
	if fromEmail == "" {
		fromEmail = username
	}

	// TLSMandatory covers real providers: STARTTLS on 587, implicit TLS on 465.
	// A plaintext local catcher (e.g. Mailpit) would need TLSOpportunistic instead.
	client, err := mail.NewClient(host,
		mail.WithPort(port),
		mail.WithSMTPAuth(mail.SMTPAuthAutoDiscover),
		mail.WithUsername(username),
		mail.WithPassword(password),
		mail.WithTLSPortPolicy(mail.TLSMandatory),
	)
	if err != nil {
		return nil, fmt.Errorf("creating SMTP client: %w", err)
	}

	m := &SMTPMailer{client: client}
	m.sender = sender{identity: newIdentity(fromEmail, fromName, hackathonName), portalURL: portalURL, deliver: m.deliver}
	return m, nil
}

// deliver sends a rendered email to a single recipient. The banner the layout
// references by Content-ID is embedded inline; any further attachments are
// delivered as regular downloads.
func (m *SMTPMailer) deliver(msg message) error {
	out := mail.NewMsg()
	if err := out.FromFormat(msg.from.FromName, msg.from.FromEmail); err != nil {
		return fmt.Errorf("setting from address: %w", err)
	}
	if msg.replyTo != "" {
		if err := out.ReplyTo(msg.replyTo); err != nil {
			return fmt.Errorf("setting reply-to address: %w", err)
		}
	}
	if err := out.AddToFormat(msg.toName, msg.toEmail); err != nil {
		return fmt.Errorf("setting to address: %w", err)
	}
	out.Subject(msg.subject)
	out.SetBodyString(mail.TypeTextHTML, msg.html)

	if msg.usesBrandImage() {
		if err := out.EmbedReader(brandImageContentID, bytes.NewReader(brandImage), mail.WithFileContentType(brandImageContentType)); err != nil {
			return fmt.Errorf("embedding email banner: %w", err)
		}
	}
	for _, a := range msg.attachments {
		if err := out.AttachReader(a.Filename, bytes.NewReader(a.Content), mail.WithFileContentType(mail.ContentType(a.ContentType))); err != nil {
			return fmt.Errorf("attaching %s: %w", a.Filename, err)
		}
	}

	if err := m.client.DialAndSend(out); err != nil {
		return fmt.Errorf("sending email: %w", err)
	}

	return nil
}
