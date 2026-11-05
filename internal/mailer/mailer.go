package mailer

import (
	"embed"
	"fmt"
	"html/template"
	"time"

	qrcode "github.com/skip2/go-qrcode"

	"github.com/hackutd/harp/internal/slug"
)

const (
	// DefaultHackathonName is the fallback event name used in email subjects
	// and bodies when HACKATHON_NAME is unset.
	DefaultHackathonName = "Hackathon"

	// defaultQRAttachmentFilename is used when the configured event name has no
	// ASCII characters to build a filename from.
	defaultQRAttachmentFilename = "qr-code.png"

	// brandImageContentID is the Content-ID the layout's banner references as
	// cid:zero-day-banner.jpg. The image is attached inline on every send so
	// the header renders without the client having to fetch a remote asset.
	brandImageContentID   = "zero-day-banner.jpg"
	brandImageContentType = "image/jpeg"
)

// brandImage is the email banner. It is compiled into the binary so every
// send has it regardless of the working directory or container layout. It is
// a JPEG rather than WebP because Outlook for Windows cannot display WebP, and
// it is sized to 1200px (2x the 600px layout) because it rides along with
// every email.
//
//go:embed assets/zero-day-banner.jpg
var brandImage []byte

// BrandImageSrc is how a template shows the banner: by Content-ID, attached
// inline to every email that references it.
const BrandImageSrc = "cid:" + brandImageContentID

// BrandImage returns the banner's bytes and media type.
func BrandImage() ([]byte, string) {
	return brandImage, brandImageContentType
}

// Attachment is a provider-agnostic file to attach to an outgoing email.
type Attachment struct {
	Filename    string
	ContentType string
	Content     []byte
}

// qrAttachment renders the hacker's check-in QR code as a PNG attachment
// named after the configured event.
func qrAttachment(hackathonName, code string) (Attachment, error) {
	png, err := qrcode.Encode(code, qrcode.Medium, 256)
	if err != nil {
		return Attachment{}, fmt.Errorf("generating QR code: %w", err)
	}
	return Attachment{Filename: qrAttachmentFilename(hackathonName), ContentType: "image/png", Content: png}, nil
}

// qrAttachmentFilename names the attached QR image after the configured event,
// so a hacker saves smu-hacks-2027-qr-code.png rather than a file named after
// whoever happens to run the upstream project.
//
// Mail clients handle non-ASCII attachment names inconsistently, so the slug is
// reduced to ASCII the same way download filenames are.
func qrAttachmentFilename(hackathonName string) string {
	name := slug.ASCII(slug.Hackathon(hackathonName))
	if name == "" || name == slug.UnconfiguredHackathon {
		return defaultQRAttachmentFilename
	}
	return name + "-qr-code.png"
}

//go:embed template/*
var FS embed.FS

// Decision is the outcome communicated by a decision email. It mirrors the
// decided application statuses without importing the store package.
type Decision string

const (
	DecisionAccepted   Decision = "accepted"
	DecisionWaitlisted Decision = "waitlisted"
	DecisionRejected   Decision = "rejected"
)

type Client interface {
	SendMagicLinkEmail(toEmail, magicLink string, codeLifetime time.Duration) error
	// SendQREmail attaches a QR encoding qrCode, the person's signed code link.
	SendQREmail(toEmail, toName, qrCode string) error
	SendWalkInQueuedEmail(toEmail string, position int) error
	SendWalkInAcceptedEmail(toEmail string) error
	SendDecisionEmail(toEmail, toName string, decision Decision) error
	SendDecisionsReleasedEmail(toEmail, toName string) error
	// SendHardwareDecisionEmail tells one teammate their hardware request was
	// approved or turned down.
	SendHardwareDecisionEmail(toEmail, toName string, approved bool, data TemplateData) error
	// SendKeyEmail sends one person the built-in email under key (a 3D print,
	// team invite or sponsor code email), or its saved replacement.
	SendKeyEmail(toEmail, toName, key string, data TemplateData) error
	// SendTemplate sends t rendered with data, for test sends and campaigns.
	SendTemplate(toEmail, toName string, t Template, data TemplateData) error
	// Preview renders t with data exactly as a send would.
	Preview(t Template, data TemplateData) (subject, html string, err error)
	// SetIdentityResolver installs a resolver consulted on every send so the
	// hackathon name and sender identity can come from runtime settings
	// instead of the env vars used at boot.
	SetIdentityResolver(fn IdentityFunc)
	// SetTemplateResolver installs the lookup for templates edited on the
	// Emails page. Without one, every email uses its built-in template.
	SetTemplateResolver(fn TemplateFunc)
}

func magicLinkLifetime(duration time.Duration) string {
	minutes := int(duration.Round(time.Minute) / time.Minute)
	if minutes <= 0 {
		return "a short time"
	}
	if minutes == 1 {
		return "1 minute"
	}
	if minutes%60 == 0 {
		hours := minutes / 60
		if hours == 1 {
			return "1 hour"
		}
		return fmt.Sprintf("%d hours", hours)
	}
	return fmt.Sprintf("%d minutes", minutes)
}

// Identity is the sender identity and event name used in outgoing email.
type Identity struct {
	FromEmail     string
	FromName      string
	HackathonName string
	// ReplyTo is where replies go when a template sets none; empty leaves
	// them going to FromEmail.
	ReplyTo string
}

// IdentityFunc resolves the identity at send time. Empty fields fall back to
// the env-configured defaults.
type IdentityFunc func() Identity

type identity struct {
	defaults Identity
	resolver IdentityFunc
}

func newIdentity(fromEmail, fromName, hackathonName string) identity {
	if hackathonName == "" {
		hackathonName = DefaultHackathonName
	}
	if fromName == "" {
		fromName = hackathonName
	}
	return identity{defaults: Identity{FromEmail: fromEmail, FromName: fromName, HackathonName: hackathonName}}
}

func (i *identity) SetIdentityResolver(fn IdentityFunc) {
	i.resolver = fn
}

func (i *identity) resolve() Identity {
	out := i.defaults
	if i.resolver == nil {
		return out
	}

	override := i.resolver()
	if override.HackathonName != "" {
		out.HackathonName = override.HackathonName
	}
	if override.FromEmail != "" {
		out.FromEmail = override.FromEmail
	}
	if override.FromName != "" {
		out.FromName = override.FromName
	}
	if override.ReplyTo != "" {
		out.ReplyTo = override.ReplyTo
	}

	return out
}

type Config struct {
	FromEmail     string
	FromName      string
	HackathonName string
	PortalURL     string
	SendGrid      SendGridConfig
	SMTP          SMTPConfig
}

// decisionKey maps a decision to its template key. An unknown decision is an
// error, never silently send the wrong email.
func decisionKey(decision Decision) (string, error) {
	switch decision {
	case DecisionAccepted:
		return KeyDecisionAccepted, nil
	case DecisionWaitlisted:
		return KeyDecisionWaitlisted, nil
	case DecisionRejected:
		return KeyDecisionRejected, nil
	}
	return "", fmt.Errorf("unknown decision: %q", decision)
}

// detailRow is one label/value line in an email's details table.
type detailRow struct {
	Label   string
	Value   string
	Accent  bool
	Success bool
	Warning bool
}

// emailButton is an email's primary call to action.
type emailButton struct {
	URL   string
	Label string
}

// templateFuncs lets an email hand several values to a shared layout block,
// which a template call alone can't do.
var templateFuncs = template.FuncMap{
	"brandImage": func() string { return brandImageContentID },
	"row":        func(label, value string) detailRow { return detailRow{Label: label, Value: value} },
	"accentRow":  func(label, value string) detailRow { return detailRow{Label: label, Value: value, Accent: true} },
	"successRow": func(label, value string) detailRow { return detailRow{Label: label, Value: value, Success: true} },
	"warningRow": func(label, value string) detailRow { return detailRow{Label: label, Value: value, Warning: true} },
	"button":     func(url, label string) emailButton { return emailButton{URL: url, Label: label} },
}

type SendGridConfig struct {
	APIKey string
	// UnsubscribeGroupID is the SendGrid unsubscribe group custom emails are
	// sent with. Zero sends them without an unsubscribe link.
	UnsubscribeGroupID int
}

type SMTPConfig struct {
	Host     string
	Port     int
	Username string
	Password string
}

// New selects a mailer provider based on cfg: SMTP when EMAIL_HOST is set,
// otherwise SendGrid when SENDGRID_API_KEY is set. At least one is required.
func New(cfg Config) (Client, error) {
	switch {
	case cfg.SMTP.Host != "":
		if cfg.SMTP.Username == "" || cfg.SMTP.Password == "" {
			return nil, fmt.Errorf("EMAIL_HOST is set but EMAIL_USERNAME and EMAIL_PASSWORD are required for SMTP")
		}
		return NewSMTP(
			cfg.SMTP.Host,
			cfg.SMTP.Port,
			cfg.SMTP.Username,
			cfg.SMTP.Password,
			cfg.FromEmail,
			cfg.FromName,
			cfg.HackathonName,
			cfg.PortalURL,
		)
	case cfg.SendGrid.APIKey != "":
		return NewSendGrid(cfg.SendGrid, cfg.FromEmail, cfg.FromName, cfg.HackathonName, cfg.PortalURL), nil
	default:
		return nil, fmt.Errorf("no mailer configured: set SMTP (EMAIL_HOST, EMAIL_USERNAME, EMAIL_PASSWORD) or SENDGRID_API_KEY")
	}
}
