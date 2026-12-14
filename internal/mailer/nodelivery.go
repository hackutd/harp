package mailer

import "time"

// noDeliveryClient reports every send as delivered without sending anything.
// The public demo hands visitors super admin, so nothing they do there may
// reach a real inbox. Preview still renders through the wrapped client.
type noDeliveryClient struct {
	Client
}

// WithoutDelivery wraps inner so no email ever leaves, sign-in links included.
func WithoutDelivery(inner Client) Client {
	return &noDeliveryClient{Client: inner}
}

func (*noDeliveryClient) SendMagicLinkEmail(string, string, time.Duration) error { return nil }

func (*noDeliveryClient) SendQREmail(string, string, string) error { return nil }

func (*noDeliveryClient) SendWalkInQueuedEmail(string, int) error { return nil }

func (*noDeliveryClient) SendWalkInAcceptedEmail(string) error { return nil }

func (*noDeliveryClient) SendDecisionEmail(string, string, Decision) error { return nil }

func (*noDeliveryClient) SendDecisionsReleasedEmail(string, string) error { return nil }

func (*noDeliveryClient) SendHardwareDecisionEmail(string, string, bool, TemplateData) error {
	return nil
}

func (*noDeliveryClient) SendKeyEmail(string, string, string, TemplateData) error { return nil }

func (*noDeliveryClient) SendTemplate(string, string, Template, TemplateData) error { return nil }
