package mailer

import (
	"bytes"
	"errors"
	"fmt"
	"html/template"
	"strings"
	texttemplate "text/template"
)

// Keys of the emails the portal sends on its own. A template saved under one
// of these keys replaces the built-in for every send.
const (
	KeyMagicLink          = "magic_link"
	KeyDecisionAccepted   = "decision_accepted"
	KeyDecisionWaitlisted = "decision_waitlisted"
	KeyDecisionRejected   = "decision_rejected"
	KeyDecisionsReleased  = "decisions_released"
	KeyQR                 = "qr_email"
	KeyWalkInQueued       = "walk_in_queued"
	KeyWalkInAccepted     = "walk_in_accepted"
	KeyHardwareApproved   = "hardware_approved"
	KeyHardwareRejected   = "hardware_rejected"
	KeyPrintChanges       = "print_changes_requested"
	KeyPrintRejected      = "print_rejected"
	KeyPrintReady         = "print_ready"
	KeyTeamInvite         = "team_invite"
	KeyCodeApproved       = "code_approved"
	KeyJuryTable          = "jury_table"
)

// Template is an editable email. Subject and HTML are Go templates executed
// with TemplateData; HTML is the whole document.
type Template struct {
	Subject string
	HTML    string
	// FromName replaces the sender name for this email; empty keeps the
	// configured one. The sending address never changes.
	FromName string
	ReplyTo  string
	// AttachQR attaches the recipient's check-in QR code.
	AttachQR bool
	// Attachments go to every recipient as they are.
	Attachments []Attachment
	// Unsubscribe marks a custom email: it carries an unsubscribe link and
	// skips anyone who opted out, when the provider has a list configured.
	// Every other email reaches people who unsubscribed.
	Unsubscribe bool
}

// TemplateData is what every template can reference. Fields a send has no
// value for are left empty.
type TemplateData struct {
	Name   string
	Email  string
	UserID string
	// QRCode is what an attached QR encodes: the person's signed code link.
	// Emails that attach one are refused without it.
	QRCode        string
	HackathonName string
	PortalURL     string
	// From is the sender name the email goes out under.
	From string
	// MagicLink and Expires are only set on the sign-in email.
	MagicLink string
	Expires   string
	// Position is only set on the walk-in queued email.
	Position int
	// Hardware, PickupBy and Note are only set on the hardware decision
	// emails: what was approved, when the hold lapses, and the desk's note.
	Hardware []HardwareLine
	PickupBy string
	Note     string
	// TeamLicenses is set when approved hardware needs every teammate's
	// driver's license, not just one.
	TeamLicenses bool
	// PrintFile is only set on the 3D print emails: the STL's file name. The
	// desk's message goes in Note.
	PrintFile string
	// TeamName and InvitedBy are set on the team invite email; TeamName also
	// on the sponsor code email.
	TeamName  string
	InvitedBy string
	// Sponsor, Code and CodeLink are only set on the sponsor code email: who
	// the code is from, the code, and where to redeem it.
	Sponsor  string
	Code     string
	CodeLink string
	// Tables is only set on the judging table email: every table the
	// recipient is at, usually one.
	Tables []JuryTableLine
}

// JuryTableLine is one table on the judging table email.
type JuryTableLine struct {
	Number  string
	Project string
}

// HardwareLine is one item on a hardware decision email.
type HardwareLine struct {
	Name     string
	Quantity int
}

// TemplateFunc returns the saved template for key, or nil when the built-in
// is in use.
type TemplateFunc func(key string) (*Template, error)

type qrRule int

const (
	qrOptional qrRule = iota
	qrRequired
	// qrNever marks emails sent before the recipient has a user to encode.
	qrNever
)

// Builtin is an email the portal sends without anyone pressing send.
type Builtin struct {
	Key         string
	Name        string
	Kind        string
	Description string
	Default     Template
	qr          qrRule
}

const (
	KindDecision  = "decision"
	KindAutomatic = "automatic"
	KindCampaign  = "campaign"
)

// Builtins lists every built-in email in the order the Emails page shows them.
var Builtins = []Builtin{
	{Key: KeyDecisionAccepted, Name: "Accepted", Kind: KindDecision, Description: "Sent to accepted applicants when decisions are emailed.",
		Default: builtinTemplate(KeyDecisionAccepted, "Welcome to {{.HackathonName}}")},
	{Key: KeyDecisionWaitlisted, Name: "Waitlisted", Kind: KindDecision, Description: "Sent to waitlisted applicants when decisions are emailed.",
		Default: builtinTemplate(KeyDecisionWaitlisted, "You're on the {{.HackathonName}} waitlist")},
	{Key: KeyDecisionRejected, Name: "Rejected", Kind: KindDecision, Description: "Sent to rejected applicants when decisions are emailed.",
		Default: builtinTemplate(KeyDecisionRejected, "Your {{.HackathonName}} application")},
	{Key: KeyDecisionsReleased, Name: "Decisions are out", Kind: KindDecision, Description: "The announcement that sends applicants to the portal without revealing their decision.",
		Default: builtinTemplate(KeyDecisionsReleased, "{{.HackathonName}} decisions are out")},
	{Key: KeyMagicLink, Name: "Sign-in link", Kind: KindAutomatic, Description: "Sent when someone signs in by email. If this template fails, the built-in one is sent instead.",
		Default: builtinTemplate(KeyMagicLink, "Your Zero Day access link"), qr: qrNever},
	{Key: KeyQR, Name: "Check-in QR code", Kind: KindAutomatic, Description: "Sent with the hacker's check-in QR code attached.",
		Default: withQR(builtinTemplate(KeyQR, "Your {{.HackathonName}} QR code")), qr: qrRequired},
	{Key: KeyWalkInQueued, Name: "Walk-in queued", Kind: KindAutomatic, Description: "Sent when a walk-in joins the queue at check-in.",
		Default: builtinTemplate(KeyWalkInQueued, "You're #{{.Position}} in the {{.HackathonName}} walk-in queue"), qr: qrNever},
	{Key: KeyWalkInAccepted, Name: "Walk-in admitted", Kind: KindAutomatic, Description: "Sent when a walk-in is let in from the queue.",
		Default: builtinTemplate(KeyWalkInAccepted, "You're in for {{.HackathonName}}"), qr: qrNever},
	{Key: KeyHardwareApproved, Name: "Hardware approved", Kind: KindAutomatic, Description: "Sent to every teammate when a hardware request is approved: pick up within the hour with a driver's license.",
		Default: builtinTemplate(KeyHardwareApproved, "Your hardware is ready to pick up")},
	{Key: KeyHardwareRejected, Name: "Hardware not approved", Kind: KindAutomatic, Description: "Sent to every teammate when a hardware request is turned down.",
		Default: builtinTemplate(KeyHardwareRejected, "Your {{.HackathonName}} hardware request")},
	{Key: KeyPrintChanges, Name: "3D print needs changes", Kind: KindAutomatic, Description: "Sent to every teammate when the print desk sends a file back to be fixed, with the desk's message.",
		Default: builtinTemplate(KeyPrintChanges, "Your 3D print needs changes")},
	{Key: KeyPrintRejected, Name: "3D print not printed", Kind: KindAutomatic, Description: "Sent to every teammate when a 3D print is turned down.",
		Default: builtinTemplate(KeyPrintRejected, "Your {{.HackathonName}} 3D print")},
	{Key: KeyPrintReady, Name: "3D print ready", Kind: KindAutomatic, Description: "Sent to every teammate when their 3D print is done and waiting at the desk.",
		Default: builtinTemplate(KeyPrintReady, "Your 3D print is ready to pick up")},
	{Key: KeyTeamInvite, Name: "Team invite", Kind: KindAutomatic, Description: "Sent when a teammate invites a hacker to join their team. They accept on Harp.",
		Default: builtinTemplate(KeyTeamInvite, "{{.InvitedBy}} invited you to {{.TeamName}}")},
	{Key: KeyCodeApproved, Name: "Sponsor code approved", Kind: KindAutomatic, Description: "Sent to every teammate when organizers approve a sponsor code request (NVIDIA and the like), with the code.",
		Default: builtinTemplate(KeyCodeApproved, "Your {{.Sponsor}} code is here")},
	{Key: KeyJuryTable, Name: "Judging table", Kind: KindAutomatic, Description: "Sent to everyone in the jury CSV imported on the Jury page, Harp account or not, with their table number. Re-imports only email people whose table is new or changed.",
		Default: builtinTemplate(KeyJuryTable, "Your {{.HackathonName}} judging table"), qr: qrNever},
}

// CampaignStarter is the content a new custom email starts from.
var CampaignStarter = builtinTemplate("campaign", "An update from {{.HackathonName}}")

// BuiltinByKey returns the built-in email for key.
func BuiltinByKey(key string) (Builtin, bool) {
	for _, b := range Builtins {
		if b.Key == key {
			return b, true
		}
	}
	return Builtin{}, false
}

// builtinTemplate turns one of the bundled emails into a single editable
// document: its blocks followed by the shared frame from layout.html.
func builtinTemplate(file, subject string) Template {
	layout, err := FS.ReadFile("template/layout.html")
	if err != nil {
		panic(err)
	}
	body, err := FS.ReadFile("template/" + file + ".html")
	if err != nil {
		panic(err)
	}
	return Template{
		Subject: subject,
		HTML:    "{{template \"layout\" .}}\n\n" + string(body) + "\n" + string(layout),
	}
}

func withQR(t Template) Template {
	t.AttachQR = true
	return t
}

// Render executes t's subject and HTML with data.
func Render(t Template, data TemplateData) (subject, html string, err error) {
	subjectTmpl, err := texttemplate.New("subject").Parse(t.Subject)
	if err != nil {
		return "", "", fmt.Errorf("subject: %w", err)
	}
	var s strings.Builder
	if err := subjectTmpl.Execute(&s, data); err != nil {
		return "", "", fmt.Errorf("subject: %w", err)
	}

	htmlTmpl, err := template.New("email").Funcs(templateFuncs).Parse(t.HTML)
	if err != nil {
		return "", "", err
	}
	var body bytes.Buffer
	if err := htmlTmpl.Execute(&body, data); err != nil {
		return "", "", err
	}

	return strings.TrimSpace(s.String()), body.String(), nil
}

// SampleData is the made-up recipient used for previews, test sends and
// checking a template before it is saved.
func SampleData(userID, email string) TemplateData {
	return TemplateData{
		Name:      "Alex",
		Email:     email,
		UserID:    userID,
		MagicLink: "https://example.com/auth/verify?token=sample-sign-in-token",
		Expires:   "15 minutes",
		Position:  7,
		Hardware:  []HardwareLine{{Name: "Raspberry Pi 5", Quantity: 1}, {Name: "830-point breadboard", Quantity: 2}},
		PickupBy:  "3:42 PM",
		Note:      "Questions? Find us at the hardware desk.",
		PrintFile: "phone-mount.stl",
		TeamName:  "Byte Me",
		InvitedBy: "Sam",
		Sponsor:   "NVIDIA",
		Code:      "SAMPLE-CODE-1234",
		CodeLink:  "https://example.com/redeem",
		Tables:    []JuryTableLine{{Number: "42", Project: "Byte Me Bot"}},
	}
}

// Check reports what makes t unusable for the email under key, given its
// rendered HTML. Custom campaigns have no extra rules.
func Check(key string, t Template, renderedHTML string) error {
	b, ok := BuiltinByKey(key)
	if !ok {
		return nil
	}
	switch {
	case b.qr == qrRequired && !t.AttachQR:
		return errors.New("this email must attach the QR code")
	case b.qr == qrNever && t.AttachQR:
		return errors.New("this email can't attach a QR code: it goes out before the recipient has one")
	case key == KeyMagicLink && !strings.Contains(renderedHTML, SampleData("", "").MagicLink):
		return errors.New("the sign-in email must include {{.MagicLink}}")
	}
	return nil
}
