package mailer

import (
	"fmt"
	"strings"
	"time"
)

// message is one rendered email, ready for a provider to deliver.
type message struct {
	from        Identity
	replyTo     string
	toEmail     string
	toName      string
	subject     string
	html        string
	attachments []Attachment
	// unsubscribe is set on custom emails, which honor unsubscribes.
	unsubscribe bool
}

// usesBrandImage reports whether the HTML shows the inline banner, which is
// only attached when it does.
func (m message) usesBrandImage() bool {
	return strings.Contains(m.html, BrandImageSrc)
}

// sender renders templates and hands each message to its provider's deliver.
// SendGrid and SMTP differ only in deliver.
type sender struct {
	identity
	portalURL string
	templates TemplateFunc
	// unsubscribeURL is where a custom email's unsubscribe link points; empty
	// when the provider has no unsubscribe list, and custom emails go without.
	unsubscribeURL string
	deliver        func(message) error
}

func (s *sender) SetTemplateResolver(fn TemplateFunc) {
	s.templates = fn
}

func (s *sender) SendMagicLinkEmail(toEmail, magicLink string, codeLifetime time.Duration) error {
	return s.sendKey(KeyMagicLink, toEmail, toEmail, TemplateData{
		Email:     toEmail,
		MagicLink: magicLink,
		Expires:   magicLinkLifetime(codeLifetime),
	})
}

func (s *sender) SendDecisionEmail(toEmail, toName string, decision Decision) error {
	key, err := decisionKey(decision)
	if err != nil {
		return err
	}
	return s.sendKey(key, toEmail, toName, TemplateData{Name: toName, Email: toEmail})
}

func (s *sender) SendDecisionsReleasedEmail(toEmail, toName string) error {
	return s.sendKey(KeyDecisionsReleased, toEmail, toName, TemplateData{Name: toName, Email: toEmail})
}

func (s *sender) SendQREmail(toEmail, toName, qrCode string) error {
	return s.sendKey(KeyQR, toEmail, toName, TemplateData{Name: toName, Email: toEmail, QRCode: qrCode})
}

func (s *sender) SendWalkInQueuedEmail(toEmail string, position int) error {
	if err := s.sendKey(KeyWalkInQueued, toEmail, toEmail, TemplateData{Email: toEmail, Position: position}); err != nil {
		return fmt.Errorf("sending walk-in queued email: %w", err)
	}
	return nil
}

func (s *sender) SendWalkInAcceptedEmail(toEmail string) error {
	if err := s.sendKey(KeyWalkInAccepted, toEmail, toEmail, TemplateData{Email: toEmail}); err != nil {
		return fmt.Errorf("sending walk-in accepted email: %w", err)
	}
	return nil
}

func (s *sender) SendHardwareDecisionEmail(toEmail, toName string, approved bool, data TemplateData) error {
	key := KeyHardwareRejected
	if approved {
		key = KeyHardwareApproved
	}
	data.Name, data.Email = toName, toEmail
	return s.sendKey(key, toEmail, toName, data)
}

func (s *sender) SendPrintEmail(toEmail, toName, key string, data TemplateData) error {
	data.Name, data.Email = toName, toEmail
	return s.sendKey(key, toEmail, toName, data)
}

func (s *sender) SendTemplate(toEmail, toName string, t Template, data TemplateData) error {
	msg, err := s.compose(t, toEmail, toName, data)
	if err != nil {
		return err
	}
	return s.deliver(msg)
}

func (s *sender) Preview(t Template, data TemplateData) (subject, html string, err error) {
	msg, err := s.compose(t, data.Email, data.Name, data)
	if err != nil {
		return "", "", err
	}
	return msg.subject, msg.html, nil
}

// sendKey sends the saved template for key, or its built-in when none is saved.
func (s *sender) sendKey(key, toEmail, toName string, data TemplateData) error {
	msg, err := s.composeSaved(key, toEmail, toName, data)
	if err != nil {
		if key != KeyMagicLink {
			return err
		}
		// Sign-in has to keep working when the saved template is broken or
		// can't be read, so it falls back to the built-in.
		b, _ := BuiltinByKey(key)
		if msg, err = s.compose(b.Default, toEmail, toName, data); err != nil {
			return err
		}
	}
	return s.deliver(msg)
}

func (s *sender) composeSaved(key, toEmail, toName string, data TemplateData) (message, error) {
	b, ok := BuiltinByKey(key)
	if !ok {
		return message{}, fmt.Errorf("unknown email template %q", key)
	}
	t := b.Default
	if s.templates != nil {
		saved, err := s.templates(key)
		if err != nil {
			return message{}, fmt.Errorf("loading %s template: %w", key, err)
		}
		if saved != nil {
			t = *saved
		}
	}
	return s.compose(t, toEmail, toName, data)
}

// compose fills in the sender-wide fields of data and renders t.
func (s *sender) compose(t Template, toEmail, toName string, data TemplateData) (message, error) {
	id := s.resolve()
	if t.FromName != "" {
		id.FromName = t.FromName
	}
	if t.ReplyTo != "" {
		id.ReplyTo = t.ReplyTo
	}
	data.HackathonName = id.HackathonName
	data.PortalURL = s.portalURL
	data.From = id.FromName

	subject, html, err := Render(t, data)
	if err != nil {
		return message{}, err
	}
	if t.Unsubscribe && s.unsubscribeURL != "" {
		html = withUnsubscribeFooter(html, s.unsubscribeURL, id.HackathonName)
	}

	msg := message{from: id, replyTo: id.ReplyTo, toEmail: toEmail, toName: toName, subject: subject, html: html,
		attachments: append([]Attachment(nil), t.Attachments...), unsubscribe: t.Unsubscribe}
	if t.AttachQR {
		if data.QRCode == "" {
			return message{}, fmt.Errorf("no QR code to attach")
		}
		qr, err := qrAttachment(id.HackathonName, data.QRCode)
		if err != nil {
			return message{}, err
		}
		msg.attachments = append(msg.attachments, qr)
	}
	return msg, nil
}
