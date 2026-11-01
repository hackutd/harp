package gcs

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"cloud.google.com/go/storage"
	"google.golang.org/api/iterator"
)

// ErrObjectNotExist is what DeleteObject and OpenObject return for a missing
// object.
var ErrObjectNotExist = storage.ErrObjectNotExist

const (
	signedURLExpiry = 15 * time.Minute
	// Images sit in pages that stay open for hours, and the browser caches them
	// for as long as their URL holds, so theirs is signed for a day.
	imageURLExpiry     = 24 * time.Hour
	resumeContentType  = "application/pdf"
	maxResumeSizeBytes = 5 * 1024 * 1024
	MaxImageSizeBytes  = 2 * 1024 * 1024
	// ModelContentType is what a 3D print upload must be sent as, gzipped:
	// an STL shrinks 3-12x, and storage keeps the exact file underneath.
	ModelContentType  = "model/stl"
	MaxModelSizeBytes = 50 * 1024 * 1024
)

var AllowedImageContentTypes = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

type GCSClient struct {
	client     *storage.Client
	bucket     *storage.BucketHandle
	bucketName string
}

func New(ctx context.Context, bucketName string) (*GCSClient, error) {
	client, err := storage.NewClient(ctx)
	if err != nil {
		return nil, err
	}

	return &GCSClient{
		client:     client,
		bucket:     client.Bucket(bucketName),
		bucketName: bucketName,
	}, nil
}

func (c *GCSClient) GenerateUploadURL(_ context.Context, objectPath string) (string, error) {
	url, err := c.bucket.SignedURL(objectPath, &storage.SignedURLOptions{
		Method:      "PUT",
		Expires:     time.Now().Add(signedURLExpiry),
		ContentType: resumeContentType,
		Headers: []string{
			fmt.Sprintf("x-goog-content-length-range:0,%d", maxResumeSizeBytes),
		},
		Scheme: storage.SigningSchemeV4,
	})
	if err != nil {
		return "", err
	}

	return url, nil
}

func (c *GCSClient) GenerateImageUploadURL(_ context.Context, objectPath string, contentType string) (string, error) {
	url, err := c.bucket.SignedURL(objectPath, &storage.SignedURLOptions{
		Method:      "PUT",
		Expires:     time.Now().Add(signedURLExpiry),
		ContentType: contentType,
		Headers: []string{
			fmt.Sprintf("x-goog-content-length-range:0,%d", MaxImageSizeBytes),
		},
		Scheme: storage.SigningSchemeV4,
	})
	if err != nil {
		return "", err
	}

	return url, nil
}

// GenerateModelUploadURL signs a gzipped upload of an STL to 3D print. The
// length range caps the gzipped bytes; whoever reads it back caps the rest.
func (c *GCSClient) GenerateModelUploadURL(_ context.Context, objectPath string) (string, error) {
	return c.bucket.SignedURL(objectPath, &storage.SignedURLOptions{
		Method:      "PUT",
		Expires:     time.Now().Add(signedURLExpiry),
		ContentType: ModelContentType,
		Headers: []string{
			"content-encoding:gzip",
			fmt.Sprintf("x-goog-content-length-range:0,%d", MaxModelSizeBytes),
		},
		Scheme: storage.SigningSchemeV4,
	})
}

func (c *GCSClient) GenerateDownloadURL(_ context.Context, objectPath string) (string, error) {
	url, err := c.bucket.SignedURL(objectPath, &storage.SignedURLOptions{
		Method:  "GET",
		Expires: time.Now().Add(signedURLExpiry),
		Scheme:  storage.SigningSchemeV4,
	})
	if err != nil {
		return "", err
	}

	return url, nil
}

func (c *GCSClient) GenerateImageDownloadURL(_ context.Context, objectPath string) (string, error) {
	return c.bucket.SignedURL(objectPath, &storage.SignedURLOptions{
		Method:  "GET",
		Expires: time.Now().Add(imageURLExpiry),
		Scheme:  storage.SigningSchemeV4,
	})
}

func (c *GCSClient) ObjectExists(ctx context.Context, objectPath string) (bool, error) {
	_, err := c.bucket.Object(objectPath).Attrs(ctx)
	if errors.Is(err, storage.ErrObjectNotExist) {
		return false, nil
	}
	return err == nil, err
}

func (c *GCSClient) WriteObject(ctx context.Context, objectPath, contentType, cacheControl string, data []byte) error {
	w := c.bucket.Object(objectPath).NewWriter(ctx)
	w.ContentType = contentType
	w.CacheControl = cacheControl
	if _, err := w.Write(data); err != nil {
		w.Close()
		return err
	}
	return w.Close()
}

func (c *GCSClient) ListObjects(ctx context.Context, prefix string) ([]string, error) {
	objects := c.bucket.Objects(ctx, &storage.Query{Prefix: prefix})
	var paths []string

	for {
		attrs, err := objects.Next()
		if err == iterator.Done {
			return paths, nil
		}
		if err != nil {
			return nil, err
		}
		paths = append(paths, attrs.Name)
	}
}

func (c *GCSClient) DeleteObject(ctx context.Context, objectPath string) error {
	return c.bucket.Object(objectPath).Delete(ctx)
}

func (c *GCSClient) OpenObject(ctx context.Context, objectPath string) (io.ReadCloser, error) {
	return c.bucket.Object(objectPath).NewReader(ctx)
}

// OpenRawObject reads an object as stored, leaving a gzip-encoded one
// zipped, and returns its Content-Encoding.
func (c *GCSClient) OpenRawObject(ctx context.Context, objectPath string) (io.ReadCloser, string, error) {
	r, err := c.bucket.Object(objectPath).ReadCompressed(true).NewReader(ctx)
	if err != nil {
		return nil, "", err
	}
	return r, r.Attrs.ContentEncoding, nil
}

func (c *GCSClient) Close() error {
	return c.client.Close()
}

func (c *GCSClient) GeneratePublicURL(objectPath string) string {
	return fmt.Sprintf("https://storage.googleapis.com/%s/%s", c.bucketName, objectPath)
}
