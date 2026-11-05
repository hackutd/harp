package mailer

import (
	"fmt"
	"html/template"
	"strings"
)

// UnsubscribeTag is replaced by SendGrid with the link that takes the
// recipient off the unsubscribe group the email was sent with.
const UnsubscribeTag = "<%asm_group_unsubscribe_raw_url%>"

// withUnsubscribeFooter adds an unsubscribe line just before </body>, unless
// the email already links to url itself. It is added at send time because
// every saved template carries its own copy of layout.html, so a link there
// would only reach emails created after it was added.
func withUnsubscribeFooter(html, url, hackathonName string) string {
	if strings.Contains(html, url) {
		return html
	}
	footer := fmt.Sprintf(`<p style="margin: 0; padding: 0 20px 32px; color: #6b7280; font-family: Helvetica, Arial, sans-serif; font-size: 13px; line-height: 1.6; text-align: center;">Don't want these updates from %s? <a href="%s" style="color: #6b7280; text-decoration: underline">Unsubscribe</a></p>`,
		template.HTMLEscapeString(hackathonName), url)
	if i := strings.LastIndex(html, "</body>"); i >= 0 {
		return html[:i] + footer + "\n" + html[i:]
	}
	return html + footer
}
