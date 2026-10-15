package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"strings"
	"testing"

	"github.com/hackutd/harp/internal/gcs"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func testJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, w, h)), nil))
	return buf.Bytes()
}

// pngClaiming is a PNG header announcing w x h pixels, with no pixels behind it.
func pngClaiming(w, h uint32) []byte {
	chunk := binary.BigEndian.AppendUint32([]byte("IHDR"), w)
	chunk = binary.BigEndian.AppendUint32(chunk, h)
	chunk = append(chunk, 8, 2, 0, 0, 0) // 8-bit truecolor
	out := append([]byte("\x89PNG\r\n\x1a\n"), 0, 0, 0, 13)
	out = append(out, chunk...)
	return binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(chunk))
}

func imageSize(t *testing.T, data []byte) [2]int {
	t.Helper()
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	require.NoError(t, err)
	return [2]int{cfg.Width, cfg.Height}
}

func TestMakePhotoThumb(t *testing.T) {
	t.Run("shrinks an uploaded photo to the card size", func(t *testing.T) {
		thumb, err := makePhotoThumb(bytes.NewReader(testJPEG(t, 1080, 1350)))
		require.NoError(t, err)
		assert.Equal(t, [2]int{480, 600}, imageSize(t, thumb))
	})

	t.Run("never enlarges a small image", func(t *testing.T) {
		var buf bytes.Buffer
		require.NoError(t, png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 300, 200))))
		thumb, err := makePhotoThumb(&buf)
		require.NoError(t, err)
		assert.Equal(t, [2]int{300, 200}, imageSize(t, thumb))
	})

	t.Run("refuses an image too large to decode safely", func(t *testing.T) {
		_, err := makePhotoThumb(bytes.NewReader(pngClaiming(20000, 20000)))
		assert.ErrorContains(t, err, "too large")
	})

	t.Run("refuses bytes that aren't an image", func(t *testing.T) {
		_, err := makePhotoThumb(strings.NewReader("not an image"))
		assert.Error(t, err)
	})
}

func TestPhotoThumbURL(t *testing.T) {
	thumbPath := photoThumbPath(testPhotoPath)

	t.Run("makes a missing thumbnail once and reuses its URL", func(t *testing.T) {
		app := newTestApplication(t)
		mockGCS := app.gcsClient.(*gcs.MockClient)
		mockGCS.On("ObjectExists", mock.Anything, thumbPath).Return(false, nil).Once()
		mockGCS.On("OpenObject", mock.Anything, testPhotoPath).
			Return(io.NopCloser(bytes.NewReader(testJPEG(t, 1080, 1350))), nil).Once()
		mockGCS.On("WriteObject", mock.Anything, thumbPath, "image/jpeg", photoThumbCacheControl, mock.Anything).
			Return(nil).Once()
		mockGCS.On("GenerateImageDownloadURL", mock.Anything, thumbPath).Return("https://signed/thumb", nil).Once()

		for range 2 {
			url := app.photoThumbURL(context.Background(), strPtr(testPhotoPath), nil)
			require.NotNil(t, url)
			assert.Equal(t, "https://signed/thumb", *url)
		}
		mockGCS.AssertExpectations(t)
	})

	t.Run("signs an existing thumbnail without remaking it", func(t *testing.T) {
		app := newTestApplication(t)
		mockGCS := app.gcsClient.(*gcs.MockClient)
		mockGCS.On("ObjectExists", mock.Anything, thumbPath).Return(true, nil).Once()
		mockGCS.On("GenerateImageDownloadURL", mock.Anything, thumbPath).Return("https://signed/thumb", nil).Once()

		url := app.photoThumbURL(context.Background(), strPtr(testPhotoPath), nil)
		require.NotNil(t, url)
		assert.Equal(t, "https://signed/thumb", *url)
		mockGCS.AssertExpectations(t)
	})

	t.Run("shows the whole photo when it can't be shrunk, without retrying", func(t *testing.T) {
		app := newTestApplication(t)
		mockGCS := app.gcsClient.(*gcs.MockClient)
		mockGCS.On("ObjectExists", mock.Anything, thumbPath).Return(false, nil).Once()
		mockGCS.On("OpenObject", mock.Anything, testPhotoPath).
			Return(io.NopCloser(strings.NewReader("not an image")), nil).Once()
		mockGCS.On("GenerateImageDownloadURL", mock.Anything, testPhotoPath).Return("https://signed/full", nil).Once()

		for range 2 {
			url := app.photoThumbURL(context.Background(), strPtr(testPhotoPath), nil)
			require.NotNil(t, url)
			assert.Equal(t, "https://signed/full", *url)
		}
		mockGCS.AssertExpectations(t)
	})

	t.Run("uses the Google picture when nothing was uploaded", func(t *testing.T) {
		app := newTestApplication(t)
		url := app.photoThumbURL(context.Background(), nil, strPtr("https://google/pic"))
		require.NotNil(t, url)
		assert.Equal(t, "https://google/pic", *url)
	})
}
