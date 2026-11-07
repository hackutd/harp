package notion

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	rootID      = "11111111-1111-4111-8111-111111111111"
	dbBlockID   = "22222222-2222-4222-8222-222222222222"
	collID      = "33333333-3333-4333-8333-333333333333"
	viewID      = "44444444-4444-4444-8444-444444444444"
	rowID       = "55555555-5555-4555-8555-555555555555"
	rowTextID   = "66666666-6666-4666-8666-666666666666"
	navRefID    = "77777777-7777-4777-8777-777777777777"
	navBoxID    = "88888888-8888-4888-8888-888888888888"
	navToggleID = "99999999-9999-4999-8999-999999999999"
	lazyID      = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	spaceID     = "ffffffff-ffff-4fff-8fff-ffffffffffff"
)

// wrapNew and wrapOld produce the two record shapes the API has used.
func wrapNew(v map[string]any) map[string]any {
	return map[string]any{"spaceId": spaceID, "value": map[string]any{"value": v, "role": "reader"}}
}

func wrapOld(v map[string]any) map[string]any {
	return map[string]any{"value": v, "role": "reader"}
}

func title(text string) map[string]any {
	return map[string]any{"title": [][]any{{text}}}
}

var (
	rootBlock = map[string]any{
		"id": rootID, "type": "page", "alive": true, "space_id": spaceID,
		"properties": title("Zero Day Hackerpack"),
		"content":    []string{navRefID, dbBlockID},
	}
	navRef = map[string]any{
		"id": navRefID, "type": "transclusion_reference", "alive": true,
		"format": map[string]any{"transclusion_reference_pointer": map[string]any{"id": navBoxID, "spaceId": spaceID}},
	}
	navBox    = map[string]any{"id": navBoxID, "type": "transclusion_container", "alive": true, "content": []string{navToggleID}}
	navToggle = map[string]any{
		"id": navToggleID, "type": "toggle", "alive": true, "properties": title("Navigation"),
		"content": []string{"should-never-be-requested"},
	}
	dbBlock = map[string]any{
		"id": dbBlockID, "type": "collection_view", "alive": true, "space_id": spaceID,
		"collection_id": collID, "view_ids": []string{viewID},
	}
	coll = map[string]any{
		"id": collID, "name": [][]any{{"Essential Resources"}},
		"schema": map[string]any{
			"title": map[string]any{"name": "Name", "type": "title"},
			"desc":  map[string]any{"name": "description", "type": "text"},
		},
	}
	rowBlock = map[string]any{
		"id": rowID, "type": "page", "alive": true, "space_id": spaceID,
		"properties": map[string]any{"title": [][]any{{"Check-in Guide"}}, "desc": [][]any{{"What to bring"}}},
		// The row links back to the root page and pulls in the synced
		// navigation block, the same shape that makes real packs cyclic.
		"content": []string{rowTextID, lazyID, rootID, navRefID},
	}
	rowText = map[string]any{
		"id": rowTextID, "type": "text", "alive": true,
		"properties": map[string]any{"title": []any{
			[]any{"Bring your student ID. Join "},
			[]any{"Discord", []any{[]any{"a", "https://discord.gg/example"}}},
		}},
	}
	lazyBlock = map[string]any{
		"id": lazyID, "type": "bulleted_list", "alive": true, "properties": title("Check-in opens at 8 AM"),
	}
)

type fakeNotion struct {
	mu    sync.Mutex
	calls map[string]int
}

func (f *fakeNotion) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.Host != "pack.notion.site" || req.Method != http.MethodPost {
		return nil, errors.New("unexpected request " + req.Method + " " + req.URL.String())
	}
	var body map[string]any
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		return nil, err
	}

	var resp any
	key := req.URL.Path
	switch req.URL.Path {
	case "/api/v3/loadPageChunk":
		pageID, _ := body["pageId"].(string)
		key += ":" + pageID
		switch pageID {
		case rootID:
			resp = map[string]any{"cursor": map[string]any{"stack": []any{}}, "recordMap": map[string]any{
				"block": map[string]any{
					rootID: wrapNew(rootBlock), navRefID: wrapNew(navRef), navBoxID: wrapNew(navBox),
					navToggleID: wrapNew(navToggle), dbBlockID: wrapOld(dbBlock),
				},
				"collection": map[string]any{collID: wrapNew(coll)},
			}}
		case rowID:
			resp = map[string]any{"cursor": map[string]any{"stack": []any{}}, "recordMap": map[string]any{
				"block": map[string]any{
					rowID: wrapNew(rowBlock), rowTextID: wrapOld(rowText), rootID: wrapNew(rootBlock),
					navRefID: wrapNew(navRef), navBoxID: wrapNew(navBox), navToggleID: wrapNew(navToggle),
				},
			}}
		default:
			return jsonResponse(http.StatusNotFound, map[string]any{}), nil
		}
	case "/api/v3/queryCollection":
		resp = map[string]any{
			"result": map[string]any{"reducerResults": map[string]any{
				"collection_group_results": map[string]any{"blockIds": []string{rowID}},
			}},
			"recordMap": map[string]any{"block": map[string]any{rowID: wrapNew(rowBlock)}},
		}
	case "/api/v3/syncRecordValuesMain":
		resp = map[string]any{"recordMap": map[string]any{"block": map[string]any{lazyID: wrapNew(lazyBlock)}}}
	default:
		return jsonResponse(http.StatusNotFound, map[string]any{}), nil
	}

	f.mu.Lock()
	f.calls[key]++
	f.mu.Unlock()
	return jsonResponse(http.StatusOK, resp), nil
}

func jsonResponse(status int, v any) *http.Response {
	b, _ := json.Marshal(v)
	return &http.Response{
		StatusCode: status,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(string(b))),
	}
}

func TestCrawlFollowsDatabaseRowsAndStopsAtCycles(t *testing.T) {
	fake := &fakeNotion{calls: map[string]int{}}
	client := &Client{HTTP: &http.Client{Transport: fake}}

	ref, err := ParsePageURL("https://pack.notion.site/ebd/11111111111141118111111111111111")
	require.NoError(t, err)

	pages, err := client.Crawl(context.Background(), ref)
	require.NoError(t, err)
	require.Len(t, pages, 2)

	root, row := pages[0], pages[1]
	assert.Equal(t, "Zero Day Hackerpack", root.Title)
	assert.Equal(t, "https://pack.notion.site/11111111111141118111111111111111", root.URL)
	assert.Contains(t, root.Text, "Database: Essential Resources")
	assert.Contains(t, root.Text, "Check-in Guide — description: What to bring")
	assert.NotContains(t, root.Text, "Navigation")

	assert.Equal(t, "Check-in Guide", row.Title)
	assert.Equal(t, "https://pack.notion.site/55555555555545558555555555555555", row.URL)
	assert.Contains(t, row.Text, "Bring your student ID. Join Discord (https://discord.gg/example)")
	assert.Contains(t, row.Text, "- Check-in opens at 8 AM", "blocks missing from the chunk are fetched")
	assert.Contains(t, row.Text, "Page: Zero Day Hackerpack")

	// The row links back to the root; each page must be fetched exactly once.
	assert.Equal(t, 1, fake.calls["/api/v3/loadPageChunk:"+rootID])
	assert.Equal(t, 1, fake.calls["/api/v3/loadPageChunk:"+rowID])
}

func TestCrawlRootFailure(t *testing.T) {
	client := &Client{HTTP: &http.Client{Transport: &fakeNotion{calls: map[string]int{}}}}
	pages, err := client.Crawl(context.Background(), PageRef{Host: "pack.notion.site", ID: lazyID})
	require.Error(t, err)
	assert.Empty(t, pages)
}

func TestCrawlRefusesRedirectsOffNotion(t *testing.T) {
	var requested []string
	redirect := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		requested = append(requested, req.URL.String())
		return &http.Response{
			StatusCode: http.StatusTemporaryRedirect,
			Header:     http.Header{"Location": []string{"http://169.254.169.254/latest"}},
			Body:       io.NopCloser(strings.NewReader("")),
		}, nil
	})
	client := &Client{HTTP: &http.Client{Transport: redirect}}

	pages, err := client.Crawl(context.Background(), PageRef{Host: "pack.notion.site", ID: rootID})
	require.ErrorIs(t, err, ErrHostNotAllowed)
	assert.Empty(t, pages)
	assert.Equal(t, []string{"https://pack.notion.site/api/v3/loadPageChunk"}, requested)
	assert.Nil(t, client.HTTP.CheckRedirect, "the caller's client must not be modified")
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestParsePageURL(t *testing.T) {
	valid := map[string]string{
		"https://hackutd-2026.notion.site/ebd/3b163cec774080bea6c5fb7358a42dac":         "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://hackutd-2026.notion.site/Hackerpack-3b163cec774080bea6c5fb7358a42dac":  "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://www.notion.so/team/Pack-3b163cec774080bea6c5fb7358a42dac?pvs=4":        "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://x.notion.site/3b163cec-7740-80be-a6c5-fb7358a42dac/":                   "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://HACKUTD.notion.site/ebd/3B163CEC774080BEA6C5FB7358A42DAC":              "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://notion.so/3b163cec774080bea6c5fb7358a42dac":                            "3b163cec-7740-80be-a6c5-fb7358a42dac",
		"https://hackutd-2026.notion.site/ebd/3b163cec774080bea6c5fb7358a42dac#section": "3b163cec-7740-80be-a6c5-fb7358a42dac",
	}
	for raw, id := range valid {
		ref, err := ParsePageURL(raw)
		require.NoError(t, err, raw)
		assert.Equal(t, id, ref.ID, raw)
	}

	rejected := map[string]error{
		"http://hackutd.notion.site/ebd/3b163cec774080bea6c5fb7358a42dac":  ErrHostNotAllowed,
		"https://evil.example.com/ebd/3b163cec774080bea6c5fb7358a42dac":    ErrHostNotAllowed,
		"https://notion.site.evil.com/3b163cec774080bea6c5fb7358a42dac":    ErrHostNotAllowed,
		"https://evilnotion.so/3b163cec774080bea6c5fb7358a42dac":           ErrHostNotAllowed,
		"https://169.254.169.254/3b163cec774080bea6c5fb7358a42dac":         ErrHostNotAllowed,
		"https://x.notion.site:8443/3b163cec774080bea6c5fb7358a42dac":      ErrHostNotAllowed,
		"https://user:pass@x.notion.site/3b163cec774080bea6c5fb7358a42dac": ErrHostNotAllowed,
		"https://hackutd.notion.site/ebd/not-a-page":                       ErrInvalidPageURL,
		"https://hackutd.notion.site/":                                     ErrInvalidPageURL,
	}
	for raw, want := range rejected {
		_, err := ParsePageURL(raw)
		assert.ErrorIs(t, err, want, raw)
	}
}
