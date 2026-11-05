package mailer

import (
	"encoding/base64"
	"fmt"

	"github.com/sendgrid/sendgrid-go"
	"github.com/sendgrid/sendgrid-go/helpers/mail"
)

type SendGridMailer struct {
	sender
	client           *sendgrid.Client
	unsubscribeGroup int
}

func NewSendGrid(cfg SendGridConfig, fromEmail, fromName, hackathonName, portalURL string) *SendGridMailer {
	m := &SendGridMailer{client: sendgrid.NewSendClient(cfg.APIKey), unsubscribeGroup: cfg.UnsubscribeGroupID}
	m.sender = sender{identity: newIdentity(fromEmail, fromName, hackathonName), portalURL: portalURL, deliver: m.deliver}
	if cfg.UnsubscribeGroupID != 0 {
		m.unsubscribeURL = UnsubscribeTag
	}
	return m
}

// deliver sends a rendered email to a single recipient.
func (m *SendGridMailer) deliver(msg message) error {
	response, err := m.client.Send(m.build(msg))
	if err != nil {
		return fmt.Errorf("sending email: %w", err)
	}
	if response.StatusCode >= 400 {
		return fmt.Errorf("sendgrid returned status %d: %s", response.StatusCode, response.Body)
	}

	return nil
}

// build turns a rendered email into a SendGrid request. The banner the layout
// references by Content-ID is embedded inline; any further attachments are
// delivered as regular downloads.
func (m *SendGridMailer) build(msg message) *mail.SGMailV3 {
	message := mail.NewV3Mail()
	message.SetFrom(mail.NewEmail(msg.from.FromName, msg.from.FromEmail))
	if msg.replyTo != "" {
		message.SetReplyTo(mail.NewEmail("", msg.replyTo))
	}
	message.Subject = msg.subject

	p := mail.NewPersonalization()
	p.AddTos(mail.NewEmail(msg.toName, msg.toEmail))
	message.AddPersonalizations(p)
	message.AddContent(mail.NewContent("text/html", msg.html))

	switch {
	case msg.unsubscribe && m.unsubscribeGroup != 0:
		// SendGrid fills in the footer's link and drops the email for anyone
		// who left the group.
		message.SetASM(mail.NewASM().SetGroupID(m.unsubscribeGroup).AddGroupsToDisplay(m.unsubscribeGroup))
	case !msg.unsubscribe:
		// Sign-in, decision and check-in emails have to arrive even for
		// someone on the global unsubscribe list. Bounces and spam reports
		// are still honored.
		message.SetMailSettings(mail.NewMailSettings().SetBypassUnsubscribeManagement(mail.NewSetting(true)))
	}

	if msg.usesBrandImage() {
		brand := mail.NewAttachment()
		brand.SetContent(base64.StdEncoding.EncodeToString(brandImage))
		brand.SetType(brandImageContentType)
		brand.SetFilename(brandImageContentID)
		brand.SetDisposition("inline")
		brand.SetContentID(brandImageContentID)
		message.AddAttachment(brand)
	}

	for _, a := range msg.attachments {
		file := mail.NewAttachment()
		file.SetContent(base64.StdEncoding.EncodeToString(a.Content))
		file.SetType(a.ContentType)
		file.SetFilename(a.Filename)
		file.SetDisposition("attachment")
		message.AddAttachment(file)
	}

	return message
}
