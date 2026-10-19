package mailer

import (
	"errors"
	"fmt"
	"time"
)

// ErrRecipientNotAllowed is returned by a guarded client for a recipient the
// guard refuses.
var ErrRecipientNotAllowed = errors.New("recipient not allowed in this environment")

// AllowFunc reports whether email may receive mail.
type AllowFunc func(email string) (bool, error)

// guardedClient refuses every send whose recipient allow rejects. Staging holds
// a copy of prod's users, so this keeps a real mail provider from reaching them.
type guardedClient struct {
	Client
	allow AllowFunc
}

// WithRecipientGuard wraps inner so it only sends to recipients allow accepts.
// A lookup error refuses the send.
func WithRecipientGuard(inner Client, allow AllowFunc) Client {
	return &guardedClient{Client: inner, allow: allow}
}

func (g *guardedClient) check(toEmail string) error {
	ok, err := g.allow(toEmail)
	if err != nil {
		return fmt.Errorf("checking recipient: %w", err)
	}
	if !ok {
		return ErrRecipientNotAllowed
	}
	return nil
}

func (g *guardedClient) SendMagicLinkEmail(toEmail, magicLink string, codeLifetime time.Duration) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendMagicLinkEmail(toEmail, magicLink, codeLifetime)
}

func (g *guardedClient) SendQREmail(toEmail, toName, userID string) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendQREmail(toEmail, toName, userID)
}

func (g *guardedClient) SendWalkInQueuedEmail(toEmail string, position int) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendWalkInQueuedEmail(toEmail, position)
}

func (g *guardedClient) SendWalkInAcceptedEmail(toEmail string) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendWalkInAcceptedEmail(toEmail)
}

func (g *guardedClient) SendDecisionEmail(toEmail, toName string, decision Decision) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendDecisionEmail(toEmail, toName, decision)
}

func (g *guardedClient) SendDecisionsReleasedEmail(toEmail, toName string) error {
	if err := g.check(toEmail); err != nil {
		return err
	}
	return g.Client.SendDecisionsReleasedEmail(toEmail, toName)
}
