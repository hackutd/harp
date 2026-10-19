package mailer

import (
	"errors"
	"testing"
)

func TestRecipientGuard(t *testing.T) {
	inner := &MockClient{}
	inner.On("SendDecisionEmail", "admin@acmutd.co", "Ada", DecisionWaitlisted).Return(nil)

	guarded := WithRecipientGuard(inner, func(email string) (bool, error) {
		switch email {
		case "admin@acmutd.co":
			return true, nil
		case "broken@example.com":
			return false, errors.New("db down")
		}
		return false, nil
	})

	if err := guarded.SendDecisionEmail("admin@acmutd.co", "Ada", DecisionWaitlisted); err != nil {
		t.Fatalf("allowed recipient: %v", err)
	}
	if err := guarded.SendDecisionEmail("hacker@example.com", "Hal", DecisionWaitlisted); !errors.Is(err, ErrRecipientNotAllowed) {
		t.Fatalf("refused recipient: got %v", err)
	}
	if err := guarded.SendMagicLinkEmail("broken@example.com", "https://x", 0); err == nil {
		t.Fatal("lookup error must refuse the send")
	}
	inner.AssertNumberOfCalls(t, "SendDecisionEmail", 1)
	inner.AssertNotCalled(t, "SendMagicLinkEmail")
}
