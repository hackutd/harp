// Package notion reads published (public) Notion pages as plain text through
// the same unauthenticated endpoints the notion.site viewer uses. It exists so
// the hacker chat assistant can ground answers in the hackerpack without an
// integration token: anything it can read is already public on the web.
package notion

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
)

const (
	// DefaultMaxPages bounds how many pages one crawl may fetch. Every page of
	// a hackerpack links back to the root, so the cap and the visited set
	// together keep a crawl finite.
	DefaultMaxPages = 60
	// DefaultMaxPageChars truncates a single page's text.
	DefaultMaxPageChars = 30_000
	// DefaultMaxTotalChars stops the crawl once this much text is collected.
	DefaultMaxTotalChars = 200_000

	maxResponseBytes   = 8 << 20
	maxChunksPerPage   = 10
	maxRenderRounds    = 4
	maxBlocksPerSync   = 100
	maxRowsPerDatabase = 200
	crawlConcurrency   = 4
)

// ErrHostNotAllowed is returned for links that are not https notion.site or
// notion.so pages. The link is entered by a super admin, but the crawler must
// never become a way to make the server fetch arbitrary URLs.
var ErrHostNotAllowed = errors.New("notion: only https notion.site and notion.so pages can be read")

// ErrInvalidPageURL is returned when no Notion page ID can be found in a link.
var ErrInvalidPageURL = errors.New("notion: link does not contain a Notion page ID")

// PageRef identifies a public Notion page on a specific site host.
type PageRef struct {
	Host string // e.g. hackutd-2026.notion.site
	ID   string // dashed UUID
}

// PublicURL is the human-facing page URL on the site host.
func (p PageRef) PublicURL() string {
	return "https://" + p.Host + "/" + strings.ReplaceAll(p.ID, "-", "")
}

func (p PageRef) apiBase() string {
	host := p.Host
	if host == "notion.so" {
		host = "www.notion.so"
	}
	return "https://" + host + "/api/v3"
}

var (
	pageIDPattern   = regexp.MustCompile(`([0-9a-f]{32})$`)
	dashedIDPattern = regexp.MustCompile(`([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`)
)

// ParsePageURL extracts the page reference from a public Notion link, either
// an embed src (https://x.notion.site/ebd/<id>) or a page URL
// (https://x.notion.site/Title-<id>).
func ParsePageURL(raw string) (PageRef, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return PageRef{}, ErrInvalidPageURL
	}
	host := strings.ToLower(u.Hostname())
	if u.Scheme != "https" || u.User != nil || u.Port() != "" || !allowedHost(host) {
		return PageRef{}, ErrHostNotAllowed
	}

	segment := strings.ToLower(strings.TrimRight(u.Path, "/"))
	if i := strings.LastIndex(segment, "/"); i >= 0 {
		segment = segment[i+1:]
	}
	if m := dashedIDPattern.FindStringSubmatch(segment); m != nil {
		return PageRef{Host: host, ID: m[1]}, nil
	}
	if m := pageIDPattern.FindStringSubmatch(segment); m != nil {
		return PageRef{Host: host, ID: dashID(m[1])}, nil
	}
	return PageRef{}, ErrInvalidPageURL
}

func allowedHost(host string) bool {
	for _, base := range []string{"notion.site", "notion.so"} {
		if host == base || strings.HasSuffix(host, "."+base) {
			return true
		}
	}
	return false
}

// checkRedirect refuses to follow a redirect anywhere ParsePageURL would not
// accept, so a 3xx can never point the crawler at another host or scheme.
func checkRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= 10 {
		return errors.New("notion: stopped after 10 redirects")
	}
	u := req.URL
	if u.Scheme != "https" || u.User != nil || u.Port() != "" || !allowedHost(strings.ToLower(u.Hostname())) {
		return ErrHostNotAllowed
	}
	return nil
}

func dashID(id string) string {
	id = strings.ReplaceAll(strings.ToLower(id), "-", "")
	if len(id) != 32 {
		return id
	}
	return id[0:8] + "-" + id[8:12] + "-" + id[12:16] + "-" + id[16:20] + "-" + id[20:32]
}

// Page is one crawled Notion page rendered as plain text. Child pages and
// database rows are separate Pages; their parent only lists them by title.
type Page struct {
	ID    string
	Title string
	URL   string
	Text  string
}

// Client crawls public Notion pages. The zero value is not usable; set HTTP.
type Client struct {
	HTTP          *http.Client
	MaxPages      int
	MaxPageChars  int
	MaxTotalChars int
}

func (c *Client) limits() (pages, pageChars, totalChars int) {
	pages, pageChars, totalChars = c.MaxPages, c.MaxPageChars, c.MaxTotalChars
	if pages <= 0 {
		pages = DefaultMaxPages
	}
	if pageChars <= 0 {
		pageChars = DefaultMaxPageChars
	}
	if totalChars <= 0 {
		totalChars = DefaultMaxTotalChars
	}
	return pages, pageChars, totalChars
}

// Crawl reads root and every page reachable from it through child pages and
// inline database rows, breadth first, up to the client's limits.
//
// A root that cannot be read is an error with no pages. Failures below the
// root (a private child page, a timeout part way through) are returned joined
// in err alongside every page that was read, so callers can use the partial
// result and log the rest.
func (c *Client) Crawl(ctx context.Context, root PageRef) ([]Page, error) {
	maxPages, maxPageChars, maxTotalChars := c.limits()

	first, children, err := c.readPage(ctx, root, maxPageChars)
	if err != nil {
		return nil, err
	}
	pages := []Page{first}
	total := len(first.Text)
	visited := map[string]bool{root.ID: true}
	var errs []error

	frontier := c.unvisited(children, visited, maxPages-len(pages))
	for len(frontier) > 0 && total < maxTotalChars {
		if err := ctx.Err(); err != nil {
			errs = append(errs, err)
			break
		}

		type result struct {
			page     Page
			children []string
			err      error
		}
		results := make([]result, len(frontier))
		sem := make(chan struct{}, crawlConcurrency)
		var wg sync.WaitGroup
		for i, id := range frontier {
			wg.Add(1)
			go func() {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				page, kids, err := c.readPage(ctx, PageRef{Host: root.Host, ID: id}, maxPageChars)
				results[i] = result{page: page, children: kids, err: err}
			}()
		}
		wg.Wait()

		var next []string
		for _, res := range results {
			if res.err != nil {
				errs = append(errs, res.err)
				continue
			}
			if total >= maxTotalChars {
				break
			}
			pages = append(pages, res.page)
			total += len(res.page.Text)
			next = append(next, res.children...)
		}
		frontier = c.unvisited(next, visited, maxPages-len(pages))
	}
	return pages, errors.Join(errs...)
}

// unvisited returns up to limit IDs not yet seen, marking them visited.
func (c *Client) unvisited(ids []string, visited map[string]bool, limit int) []string {
	var out []string
	for _, id := range ids {
		if len(out) >= limit {
			break
		}
		if visited[id] {
			continue
		}
		visited[id] = true
		out = append(out, id)
	}
	return out
}

// readPage loads one page and renders it, fetching any blocks or database
// rows the first chunk did not include. It returns the child page IDs to
// crawl next.
func (c *Client) readPage(ctx context.Context, ref PageRef, maxChars int) (Page, []string, error) {
	rec := newRecords()
	if err := c.loadPage(ctx, ref, rec); err != nil {
		return Page{}, nil, fmt.Errorf("notion: load page %s: %w", ref.ID, err)
	}
	pageBlock, ok := rec.blocks[ref.ID]
	if !ok || !pageBlock.alive() {
		return Page{}, nil, fmt.Errorf("notion: page %s is missing or not public", ref.ID)
	}

	r := &renderer{rec: rec, host: ref.Host}
	for round := 0; ; round++ {
		r.reset()
		r.renderChildren(pageBlock.Content, 0)
		if (len(r.missingBlocks) == 0 && len(r.missingQueries) == 0) || round == maxRenderRounds {
			break
		}
		if err := c.syncBlocks(ctx, ref, r.missingBlocks, rec); err != nil {
			return Page{}, nil, fmt.Errorf("notion: load blocks for %s: %w", ref.ID, err)
		}
		for _, q := range r.missingQueries {
			if err := c.queryCollection(ctx, ref, q, rec); err != nil {
				return Page{}, nil, fmt.Errorf("notion: query database for %s: %w", ref.ID, err)
			}
		}
	}

	text := strings.TrimSpace(r.sb.String())
	if len(text) > maxChars {
		text = truncateUTF8(text, maxChars)
	}
	title := r.richText(pageBlock.Properties["title"])
	if title == "" {
		title = "Untitled"
	}
	return Page{ID: ref.ID, Title: title, URL: ref.PublicURL(), Text: text}, r.children, nil
}

func truncateUTF8(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && n < len(s) && (s[n]&0xC0) == 0x80 {
		n--
	}
	return s[:n]
}

// --- Records ---------------------------------------------------------------

type pointer struct {
	ID      string `json:"id"`
	SpaceID string `json:"spaceId"`
}

type block struct {
	ID           string                     `json:"id"`
	Type         string                     `json:"type"`
	Alive        *bool                      `json:"alive"`
	Properties   map[string]json.RawMessage `json:"properties"`
	Content      []string                   `json:"content"`
	CollectionID string                     `json:"collection_id"`
	ViewIDs      []string                   `json:"view_ids"`
	SpaceID      string                     `json:"space_id"`
	Format       struct {
		TransclusionReferencePointer *pointer `json:"transclusion_reference_pointer"`
		TableBlockColumnOrder        []string `json:"table_block_column_order"`
	} `json:"format"`
}

func (b block) alive() bool { return b.Alive == nil || *b.Alive }

type collection struct {
	ID     string          `json:"id"`
	Name   json.RawMessage `json:"name"`
	Schema map[string]struct {
		Name string `json:"name"`
		Type string `json:"type"`
	} `json:"schema"`
}

type records struct {
	blocks      map[string]block
	collections map[string]collection
	// rows holds the row page IDs of each queried database, keyed by
	// collection ID. A present-but-empty entry means "queried, no rows".
	rows map[string][]string
}

func newRecords() *records {
	return &records{
		blocks:      map[string]block{},
		collections: map[string]collection{},
		rows:        map[string][]string{},
	}
}

type recordMap struct {
	Block      map[string]json.RawMessage `json:"block"`
	Collection map[string]json.RawMessage `json:"collection"`
}

// merge decodes a recordMap into rec. Records arrive wrapped either as
// {"value": {...}} or, in the newer API shape, {"value": {"value": {...}}}.
func (rec *records) merge(m recordMap) {
	for id, raw := range m.Block {
		var b block
		if unwrapRecord(raw, &b) && b.ID != "" {
			rec.blocks[id] = b
		}
	}
	for id, raw := range m.Collection {
		var col collection
		if unwrapRecord(raw, &col) && col.ID != "" {
			rec.collections[id] = col
		}
	}
}

func unwrapRecord(raw json.RawMessage, out any) bool {
	var outer struct {
		Value json.RawMessage `json:"value"`
	}
	if json.Unmarshal(raw, &outer) != nil || len(outer.Value) == 0 || outer.Value[0] != '{' {
		return false
	}
	value := outer.Value
	var inner struct {
		ID    string          `json:"id"`
		Value json.RawMessage `json:"value"`
	}
	if json.Unmarshal(value, &inner) == nil && inner.ID == "" && len(inner.Value) > 0 && inner.Value[0] == '{' {
		value = inner.Value
	}
	return json.Unmarshal(value, out) == nil
}

// --- API calls -------------------------------------------------------------

func (c *Client) post(ctx context.Context, endpoint string, body, out any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	// Copy the client so redirects are held to the same https Notion-host
	// rule as the link itself; the caller's client is left untouched.
	hc := *c.HTTP
	hc.CheckRedirect = checkRedirect
	resp, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
		return fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, maxResponseBytes)).Decode(out)
}

func (c *Client) loadPage(ctx context.Context, ref PageRef, rec *records) error {
	type cursor struct {
		Stack json.RawMessage `json:"stack"`
	}
	cur := cursor{Stack: json.RawMessage("[]")}
	for chunk := 0; chunk < maxChunksPerPage; chunk++ {
		var resp struct {
			Cursor    cursor    `json:"cursor"`
			RecordMap recordMap `json:"recordMap"`
		}
		err := c.post(ctx, ref.apiBase()+"/loadPageChunk", map[string]any{
			"pageId":          ref.ID,
			"limit":           100,
			"cursor":          cur,
			"chunkNumber":     chunk,
			"verticalColumns": false,
		}, &resp)
		if err != nil {
			return err
		}
		rec.merge(resp.RecordMap)

		var stack []json.RawMessage
		if json.Unmarshal(resp.Cursor.Stack, &stack) != nil || len(stack) == 0 {
			return nil
		}
		cur = resp.Cursor
	}
	return nil
}

func (c *Client) syncBlocks(ctx context.Context, ref PageRef, ids []string, rec *records) error {
	for start := 0; start < len(ids); start += maxBlocksPerSync {
		end := min(start+maxBlocksPerSync, len(ids))
		requests := make([]map[string]any, 0, end-start)
		for _, id := range ids[start:end] {
			requests = append(requests, map[string]any{
				"pointer": map[string]string{"table": "block", "id": id},
				"version": -1,
			})
		}
		var resp struct {
			RecordMap recordMap `json:"recordMap"`
		}
		if err := c.post(ctx, ref.apiBase()+"/syncRecordValuesMain", map[string]any{"requests": requests}, &resp); err != nil {
			return err
		}
		rec.merge(resp.RecordMap)
		// Mark anything still absent (deleted, or not public) as an empty
		// dead block so the next render round does not ask for it again.
		for _, id := range ids[start:end] {
			if _, ok := rec.blocks[id]; !ok {
				dead := false
				rec.blocks[id] = block{ID: id, Alive: &dead}
			}
		}
	}
	return nil
}

type collectionQuery struct {
	collectionID string
	viewID       string
	spaceID      string
}

func (c *Client) queryCollection(ctx context.Context, ref PageRef, q collectionQuery, rec *records) error {
	var resp struct {
		Result struct {
			ReducerResults struct {
				Group struct {
					BlockIDs []string `json:"blockIds"`
				} `json:"collection_group_results"`
			} `json:"reducerResults"`
		} `json:"result"`
		RecordMap recordMap `json:"recordMap"`
	}
	err := c.post(ctx, ref.apiBase()+"/queryCollection?src=initial_load", map[string]any{
		"source":         map[string]string{"type": "collection", "id": q.collectionID, "spaceId": q.spaceID},
		"collectionView": map[string]string{"id": q.viewID, "spaceId": q.spaceID},
		"loader": map[string]any{
			"type": "reducer",
			"reducers": map[string]any{
				"collection_group_results": map[string]any{"type": "results", "limit": maxRowsPerDatabase},
			},
			"searchQuery":  "",
			"userTimeZone": "UTC",
		},
	}, &resp)
	if err != nil {
		return err
	}
	rec.merge(resp.RecordMap)
	rows := resp.Result.ReducerResults.Group.BlockIDs
	if rows == nil {
		rows = []string{}
	}
	rec.rows[q.collectionID] = rows
	return nil
}

// --- Rendering -------------------------------------------------------------

type renderer struct {
	rec  *records
	host string

	sb             strings.Builder
	children       []string
	seenChildren   map[string]bool
	missingBlocks  []string
	missingSeen    map[string]bool
	missingQueries []collectionQuery
	rendering      map[string]bool
}

func (r *renderer) reset() {
	r.sb.Reset()
	r.children = nil
	r.seenChildren = map[string]bool{}
	r.missingBlocks = nil
	r.missingSeen = map[string]bool{}
	r.missingQueries = nil
	r.rendering = map[string]bool{}
}

func (r *renderer) line(depth int, prefix, text string) {
	text = strings.TrimSpace(text)
	if text == "" {
		return
	}
	r.sb.WriteString(strings.Repeat("  ", depth))
	r.sb.WriteString(prefix)
	r.sb.WriteString(text)
	r.sb.WriteByte('\n')
}

func (r *renderer) addChild(id string) {
	if !r.seenChildren[id] {
		r.seenChildren[id] = true
		r.children = append(r.children, id)
	}
}

func (r *renderer) missing(id string) {
	if !r.missingSeen[id] {
		r.missingSeen[id] = true
		r.missingBlocks = append(r.missingBlocks, id)
	}
}

func (r *renderer) renderChildren(ids []string, depth int) {
	for _, id := range ids {
		r.renderBlock(id, depth)
	}
}

func (r *renderer) renderBlock(id string, depth int) {
	b, ok := r.rec.blocks[id]
	if !ok {
		r.missing(id)
		return
	}
	// Synced blocks can reference each other; never render one inside itself.
	if !b.alive() || r.rendering[id] {
		return
	}
	r.rendering[id] = true
	defer delete(r.rendering, id)

	title := r.richText(b.Properties["title"])
	childDepth := depth + 1
	switch b.Type {
	case "page":
		r.line(depth, "Page: ", title)
		r.addChild(b.ID)
		return
	case "collection_view", "collection_view_page":
		r.renderDatabase(b, depth)
		return
	case "transclusion_reference":
		if p := b.Format.TransclusionReferencePointer; p != nil && p.ID != "" {
			r.renderBlock(p.ID, depth)
		}
		return
	case "transclusion_container", "column_list", "column":
		r.renderChildren(b.Content, depth)
		return
	case "toggle":
		// Every hackerpack page carries the same synced "Navigation" toggle
		// linking back to the other pages; it adds nothing but noise.
		if strings.EqualFold(strings.TrimSpace(title), "navigation") {
			return
		}
		r.line(depth, "", title)
	case "header":
		r.line(depth, "# ", title)
		childDepth = depth
	case "sub_header":
		r.line(depth, "## ", title)
		childDepth = depth
	case "sub_sub_header":
		r.line(depth, "### ", title)
		childDepth = depth
	case "bulleted_list", "numbered_list":
		r.line(depth, "- ", title)
	case "to_do":
		r.line(depth, "- ", title)
	case "quote":
		r.line(depth, "> ", title)
	case "bookmark":
		link := r.richText(b.Properties["link"])
		if title != "" && link != "" && title != link {
			r.line(depth, "", title+" ("+link+")")
		} else {
			r.line(depth, "", title+link)
		}
		return
	case "table":
		for _, rowID := range b.Content {
			row, ok := r.rec.blocks[rowID]
			if !ok {
				r.missing(rowID)
				continue
			}
			var cells []string
			for _, col := range b.Format.TableBlockColumnOrder {
				cells = append(cells, r.richText(row.Properties[col]))
			}
			r.line(depth, "| ", strings.Join(cells, " | "))
		}
		return
	case "divider", "image", "video", "audio", "file", "pdf", "embed", "table_of_contents",
		"breadcrumb", "alias", "external_object_instance", "drive", "figma", "button":
		return
	default:
		r.line(depth, "", title)
	}
	r.renderChildren(b.Content, childDepth)
}

func (r *renderer) renderDatabase(b block, depth int) {
	if b.CollectionID == "" || len(b.ViewIDs) == 0 {
		return
	}
	col, haveCol := r.rec.collections[b.CollectionID]
	rows, queried := r.rec.rows[b.CollectionID]
	if !queried {
		spaceID := b.SpaceID
		r.missingQueries = append(r.missingQueries, collectionQuery{
			collectionID: b.CollectionID, viewID: b.ViewIDs[0], spaceID: spaceID,
		})
		return
	}
	name := ""
	if haveCol {
		name = r.richText(col.Name)
	}
	r.line(depth, "Database: ", firstNonEmpty(name, "Untitled"))

	for _, rowID := range rows {
		row, ok := r.rec.blocks[rowID]
		if !ok {
			r.missing(rowID)
			continue
		}
		if !row.alive() {
			continue
		}
		parts := []string{firstNonEmpty(r.richText(row.Properties["title"]), "Untitled")}
		if haveCol {
			for _, key := range sortedKeys(col.Schema) {
				prop := col.Schema[key]
				if prop.Type == "title" {
					continue
				}
				if v := r.richText(row.Properties[key]); v != "" {
					parts = append(parts, prop.Name+": "+v)
				}
			}
		}
		r.line(depth+1, "- ", strings.Join(parts, " — "))
		if row.Type == "page" {
			r.addChild(row.ID)
		}
	}
}

// richText flattens Notion's [[text, [[annotation, arg]...]], ...] format.
// Links keep their target so the assistant can cite URLs (Discord invites,
// forms), page mentions become the mentioned page's title, and dates become
// their ISO value.
func (r *renderer) richText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var segments [][]json.RawMessage
	if json.Unmarshal(raw, &segments) != nil {
		return ""
	}
	var sb strings.Builder
	for _, seg := range segments {
		if len(seg) == 0 {
			continue
		}
		var text string
		if json.Unmarshal(seg[0], &text) != nil {
			continue
		}
		var annotations [][]json.RawMessage
		if len(seg) > 1 {
			_ = json.Unmarshal(seg[1], &annotations)
		}
		link := ""
		for _, ann := range annotations {
			if len(ann) < 2 {
				continue
			}
			var kind string
			if json.Unmarshal(ann[0], &kind) != nil {
				continue
			}
			switch kind {
			case "a":
				var href string
				if json.Unmarshal(ann[1], &href) == nil {
					link = r.absoluteURL(href)
				}
			case "p":
				var id string
				if json.Unmarshal(ann[1], &id) == nil {
					if b, ok := r.rec.blocks[id]; ok {
						text = r.richText(b.Properties["title"])
					} else {
						text = ""
					}
				}
			case "d":
				var d struct {
					StartDate string `json:"start_date"`
					StartTime string `json:"start_time"`
					EndDate   string `json:"end_date"`
					EndTime   string `json:"end_time"`
				}
				if json.Unmarshal(ann[1], &d) == nil {
					text = strings.TrimSpace(d.StartDate + " " + d.StartTime)
					if end := strings.TrimSpace(d.EndDate + " " + d.EndTime); end != "" {
						text += " to " + end
					}
				}
			case "u":
				text = ""
			}
		}
		if text == "‣" {
			text = ""
		}
		sb.WriteString(text)
		if link != "" && strings.TrimSpace(text) != link {
			sb.WriteString(" (" + link + ")")
		}
	}
	return strings.TrimSpace(sb.String())
}

func (r *renderer) absoluteURL(href string) string {
	if strings.HasPrefix(href, "/") {
		return "https://" + r.host + href
	}
	return href
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func sortedKeys[V any](m map[string]V) []string {
	return slices.Sorted(maps.Keys(m))
}
