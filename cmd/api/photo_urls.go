package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"math"
	"path"
	"strings"
	"sync"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	// photoURLCacheTTL is how long a signed photo URL is reused, and how long
	// the browser may keep a photo redirect. Image URLs are signed for a day
	// (internal/gcs), so one handed out at the end of this window still holds
	// for as long again.
	photoURLCacheTTL = 12 * time.Hour
	// photoURLCacheMax bounds the cache; an entry per uploaded photo and one
	// per thumbnail comfortably covers an event.
	photoURLCacheMax = 10000

	// Directory grid cards are about 200px wide; this covers them at 2x.
	photoThumbWidth   = 480
	photoThumbHeight  = 600
	photoThumbQuality = 80
	// A thumbnail never changes (a new photo gets a new path), so the browser
	// may keep it for as long as its signed URL holds.
	photoThumbCacheControl = "private, max-age=86400"
	photoThumbTimeout      = 10 * time.Second
	// Uploads are re-encoded at 1080x1350 by the portal, but the bucket takes
	// any image up to 2 MB, and a small PNG can claim enormous dimensions.
	photoThumbMaxSourceBytes = 4 << 20
	photoThumbMaxPixels      = 4096 * 4096
)

var photoRedirectCacheControl = fmt.Sprintf("private, max-age=%d", int(photoURLCacheTTL.Seconds()))

// photoThumbSlots caps how many thumbnails are made at once: a grid page can
// ask for dozens of new ones together.
var photoThumbSlots = make(chan struct{}, 4)

type signedURLEntry struct {
	url     string
	expires time.Time
}

// signedURLCache remembers signed download URLs by object path, so showing
// the same photos again doesn't re-sign every one. The zero value is ready
// to use.
type signedURLCache struct {
	mu      sync.Mutex
	entries map[string]signedURLEntry
}

func (c *signedURLCache) get(path string, now time.Time) (string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[path]
	if !ok || !now.Before(e.expires) {
		return "", false
	}
	return e.url, true
}

func (c *signedURLCache) put(path, url string, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = make(map[string]signedURLEntry)
	}
	if len(c.entries) >= photoURLCacheMax {
		for p, e := range c.entries {
			if !now.Before(e.expires) {
				delete(c.entries, p)
			}
		}
		if len(c.entries) >= photoURLCacheMax {
			c.entries = make(map[string]signedURLEntry)
		}
	}
	c.entries[path] = signedURLEntry{url: url, expires: now.Add(photoURLCacheTTL)}
}

// photoURL signs a user's uploaded profile photo, falling back to their Google
// picture. Every place a user's picture is shown resolves it through here.
func (app *application) photoURL(ctx context.Context, photoPath, profilePictureURL *string) *string {
	if photoPath != nil && *photoPath != "" && app.gcsClient != nil {
		now := time.Now()
		if url, ok := app.photoURLs.get(*photoPath, now); ok {
			return &url
		}
		url, err := app.gcsClient.GenerateImageDownloadURL(ctx, *photoPath)
		if err == nil {
			app.photoURLs.put(*photoPath, url, now)
			return &url
		}
		app.logger.Warnw("failed to sign profile photo", "error", err)
	}
	if profilePictureURL != nil && *profilePictureURL != "" {
		return profilePictureURL
	}
	return nil
}

// photoThumbURL is photoURL for directory cards and avatars: it signs a small
// copy of the uploaded photo, made the first time anyone asks for it.
func (app *application) photoThumbURL(ctx context.Context, photoPath, profilePictureURL *string) *string {
	if photoPath == nil || *photoPath == "" || app.gcsClient == nil {
		return app.photoURL(ctx, photoPath, profilePictureURL)
	}
	thumbPath := photoThumbPath(*photoPath)
	now := time.Now()
	if url, ok := app.photoURLs.get(thumbPath, now); ok {
		return &url
	}

	// Viewers asking at once share one attempt, detached from their requests so
	// the first one leaving doesn't fail it for the rest.
	v, err, _ := app.photoThumbs.Do(thumbPath, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), photoThumbTimeout)
		defer cancel()
		signed := thumbPath
		if err := app.ensurePhotoThumb(ctx, *photoPath, thumbPath); err != nil {
			// Show the photo whole. Cached under the thumbnail's key, it isn't
			// fetched and decoded again for every viewer.
			app.logger.Warnw("failed to make profile photo thumbnail", "path", *photoPath, "error", err)
			signed = *photoPath
		}
		return app.gcsClient.GenerateImageDownloadURL(ctx, signed)
	})
	if err != nil {
		app.logger.Warnw("failed to sign profile photo thumbnail", "error", err)
		return app.photoURL(ctx, photoPath, profilePictureURL)
	}
	url := v.(string)
	app.photoURLs.put(thumbPath, url, now)
	return &url
}

// photoThumbPath is where a photo's thumbnail lives: beside it, under a name
// userPhotoObjectOwner never accepts, so no one can set it as their photo.
func photoThumbPath(photoPath string) string {
	return strings.TrimSuffix(photoPath, path.Ext(photoPath)) + "_thumb.jpg"
}

// ensurePhotoThumb writes thumbPath from photoPath unless it already exists.
func (app *application) ensurePhotoThumb(ctx context.Context, photoPath, thumbPath string) error {
	exists, err := app.gcsClient.ObjectExists(ctx, thumbPath)
	if err != nil || exists {
		return err
	}

	select {
	case photoThumbSlots <- struct{}{}:
		defer func() { <-photoThumbSlots }()
	case <-ctx.Done():
		return ctx.Err()
	}

	src, err := app.gcsClient.OpenObject(ctx, photoPath)
	if err != nil {
		return err
	}
	defer src.Close()
	thumb, err := makePhotoThumb(src)
	if err != nil {
		return err
	}
	return app.gcsClient.WriteObject(ctx, thumbPath, "image/jpeg", photoThumbCacheControl, thumb)
}

// makePhotoThumb shrinks an image to fit photoThumbWidth x photoThumbHeight,
// never enlarging it, and encodes it as JPEG.
func makePhotoThumb(r io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, photoThumbMaxSourceBytes))
	if err != nil {
		return nil, err
	}
	// The header alone says how much memory decoding would take.
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > photoThumbMaxPixels {
		return nil, errors.New("photo is too large to shrink")
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}

	b := src.Bounds()
	scale := min(1, float64(photoThumbWidth)/float64(b.Dx()), float64(photoThumbHeight)/float64(b.Dy()))
	dst := image.NewRGBA(image.Rect(0, 0,
		max(1, int(math.Round(float64(b.Dx())*scale))),
		max(1, int(math.Round(float64(b.Dy())*scale)))))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Src, nil)

	var out bytes.Buffer
	if err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: photoThumbQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
