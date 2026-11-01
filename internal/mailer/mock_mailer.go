package mailer

import (
	"time"

	"github.com/stretchr/testify/mock"
)

type MockClient struct {
	mock.Mock
}

func (m *MockClient) SendMagicLinkEmail(toEmail, magicLink string, codeLifetime time.Duration) error {
	args := m.Called(toEmail, magicLink, codeLifetime)
	return args.Error(0)
}

func (m *MockClient) SendQREmail(toEmail, toName, userID string) error {
	args := m.Called(toEmail, toName, userID)
	return args.Error(0)
}

func (m *MockClient) SendWalkInQueuedEmail(toEmail string, position int) error {
	args := m.Called(toEmail, position)
	return args.Error(0)
}

func (m *MockClient) SendWalkInAcceptedEmail(toEmail string) error {
	args := m.Called(toEmail)
	return args.Error(0)
}

func (m *MockClient) SendHardwareDecisionEmail(toEmail, toName string, approved bool, data TemplateData) error {
	args := m.Called(toEmail, toName, approved, data)
	return args.Error(0)
}

func (m *MockClient) SendPrintEmail(toEmail, toName, key string, data TemplateData) error {
	args := m.Called(toEmail, toName, key, data)
	return args.Error(0)
}

func (m *MockClient) SetIdentityResolver(fn IdentityFunc) {}

func (m *MockClient) SendDecisionEmail(toEmail, toName string, decision Decision) error {
	args := m.Called(toEmail, toName, decision)
	return args.Error(0)
}

func (m *MockClient) SendDecisionsReleasedEmail(toEmail, toName string) error {
	args := m.Called(toEmail, toName)
	return args.Error(0)
}

func (m *MockClient) SendTemplate(toEmail, toName string, t Template, data TemplateData) error {
	args := m.Called(toEmail, toName, t, data)
	return args.Error(0)
}

func (m *MockClient) Preview(t Template, data TemplateData) (string, string, error) {
	args := m.Called(t, data)
	return args.String(0), args.String(1), args.Error(2)
}

func (m *MockClient) SetTemplateResolver(fn TemplateFunc) {}
