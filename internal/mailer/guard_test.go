package mailer

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRecipientGuard(t *testing.T) {
	inner := &MockClient{}
	inner.On("SendDecisionEmail", "admin@acmutd.co", "Ada", DecisionWaitlisted).Return(nil)
	inner.On("SendMagicLinkEmail", "hacker@example.com", "https://x", time.Duration(0)).Return(nil)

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
	if err := guarded.SendWalkInAcceptedEmail("broken@example.com"); err == nil {
		t.Fatal("lookup error must refuse the send")
	}
	if err := guarded.SendMagicLinkEmail("hacker@example.com", "https://x", 0); err != nil {
		t.Fatalf("magic links are not guarded: %v", err)
	}
	if err := guarded.SendTemplate("hacker@example.com", "Hal", Template{}, TemplateData{}); !errors.Is(err, ErrRecipientNotAllowed) {
		t.Fatalf("template sends are guarded: got %v", err)
	}
	if err := guarded.SendHardwareDecisionEmail("hacker@example.com", "Hal", true, TemplateData{}); !errors.Is(err, ErrRecipientNotAllowed) {
		t.Fatalf("hardware decision sends are guarded: got %v", err)
	}
	inner.AssertNumberOfCalls(t, "SendDecisionEmail", 1)
	inner.AssertNotCalled(t, "SendWalkInAcceptedEmail")
	inner.AssertNotCalled(t, "SendTemplate")
	inner.AssertNotCalled(t, "SendHardwareDecisionEmail")
}

// TestRecipientGuardCoversEverySend keeps the hand-written wrappers in step
// with the Client interface: a Send method added without one is promoted from
// the embedded client and reaches it unguarded. Every Send method is called
// on a guard that refuses everyone, with an inner client that has no
// expectations and so panics if reached.
func TestRecipientGuardCoversEverySend(t *testing.T) {
	guarded := reflect.ValueOf(WithRecipientGuard(&MockClient{}, func(string) (bool, error) { return false, nil }))
	clientType := reflect.TypeOf((*Client)(nil)).Elem()
	for i := 0; i < clientType.NumMethod(); i++ {
		name := clientType.Method(i).Name
		if !strings.HasPrefix(name, "Send") || name == "SendMagicLinkEmail" {
			continue
		}
		method := guarded.MethodByName(name)
		args := make([]reflect.Value, method.Type().NumIn())
		for j := range args {
			args[j] = reflect.Zero(method.Type().In(j))
		}
		func() {
			defer func() {
				if r := recover(); r != nil {
					t.Errorf("%s reached the inner client: not wrapped by the recipient guard", name)
				}
			}()
			out := method.Call(args)
			err, _ := out[len(out)-1].Interface().(error)
			if !errors.Is(err, ErrRecipientNotAllowed) {
				t.Errorf("%s: got %v, want ErrRecipientNotAllowed", name, err)
			}
		}()
	}
}
