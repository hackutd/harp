package gcs

import (
	"context"
	"io"
)

type Client interface {
	GenerateUploadURL(ctx context.Context, objectPath string) (string, error)
	GenerateImageUploadURL(ctx context.Context, objectPath string, contentType string) (string, error)
	GenerateModelUploadURL(ctx context.Context, objectPath string) (string, error)
	GenerateDownloadURL(ctx context.Context, objectPath string) (string, error)
	GenerateImageDownloadURL(ctx context.Context, objectPath string) (string, error)
	ObjectExists(ctx context.Context, objectPath string) (bool, error)
	WriteObject(ctx context.Context, objectPath, contentType, cacheControl string, data []byte) error
	ListObjects(ctx context.Context, prefix string) ([]string, error)
	DeleteObject(ctx context.Context, objectPath string) error
	OpenObject(ctx context.Context, objectPath string) (io.ReadCloser, error)
	OpenRawObject(ctx context.Context, objectPath string) (io.ReadCloser, string, error)
	GeneratePublicURL(objectPath string) string
	Close() error
}
