package gcs

import (
	"context"
	"io"

	"github.com/stretchr/testify/mock"
)

type MockClient struct {
	mock.Mock
}

func (m *MockClient) GenerateUploadURL(ctx context.Context, objectPath string) (string, error) {
	args := m.Called(ctx, objectPath)
	return args.String(0), args.Error(1)
}

func (m *MockClient) GenerateImageUploadURL(ctx context.Context, objectPath string, contentType string) (string, error) {
	args := m.Called(ctx, objectPath, contentType)
	return args.String(0), args.Error(1)
}

func (m *MockClient) GenerateModelUploadURL(ctx context.Context, objectPath string) (string, error) {
	args := m.Called(ctx, objectPath)
	return args.String(0), args.Error(1)
}

func (m *MockClient) GenerateDownloadURL(ctx context.Context, objectPath string) (string, error) {
	args := m.Called(ctx, objectPath)
	return args.String(0), args.Error(1)
}

func (m *MockClient) GenerateImageDownloadURL(ctx context.Context, objectPath string) (string, error) {
	args := m.Called(ctx, objectPath)
	return args.String(0), args.Error(1)
}

func (m *MockClient) ObjectExists(ctx context.Context, objectPath string) (bool, error) {
	args := m.Called(ctx, objectPath)
	return args.Bool(0), args.Error(1)
}

func (m *MockClient) WriteObject(ctx context.Context, objectPath, contentType, cacheControl string, data []byte) error {
	args := m.Called(ctx, objectPath, contentType, cacheControl, data)
	return args.Error(0)
}

func (m *MockClient) ListObjects(ctx context.Context, prefix string) ([]string, error) {
	args := m.Called(ctx, prefix)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]string), args.Error(1)
}

func (m *MockClient) OpenObject(ctx context.Context, objectPath string) (io.ReadCloser, error) {
	args := m.Called(ctx, objectPath)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(io.ReadCloser), args.Error(1)
}

func (m *MockClient) OpenRawObject(ctx context.Context, objectPath string) (io.ReadCloser, string, error) {
	args := m.Called(ctx, objectPath)
	if args.Get(0) == nil {
		return nil, args.String(1), args.Error(2)
	}
	return args.Get(0).(io.ReadCloser), args.String(1), args.Error(2)
}

func (m *MockClient) DeleteObject(ctx context.Context, objectPath string) error {
	args := m.Called(ctx, objectPath)
	return args.Error(0)
}

func (m *MockClient) Close() error {
	args := m.Called()
	return args.Error(0)
}

func (m *MockClient) GeneratePublicURL(objectPath string) string {
	args := m.Called(objectPath)
	return args.String(0)
}
