package main

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/hackutd/harp/internal/notion"
	"github.com/hackutd/harp/internal/store"
)

const (
	// chatNotionRequestTimeout bounds one request to Notion's page API.
	chatNotionRequestTimeout = 10 * time.Second
	// chatHackerpackRefreshTimeout bounds a whole refresh: the saved Notion
	// link and every page under it. It outlasts the server's 30s
	// WriteTimeout, so the handler extends its own write deadline.
	chatHackerpackRefreshTimeout = 60 * time.Second
	// chatHackerpackWriteTimeout leaves room after the crawl to save the copy
	// and answer.
	chatHackerpackWriteTimeout = chatHackerpackRefreshTimeout + 15*time.Second
)

type ChatHackerpackResponse struct {
	// URL is the saved Notion link a refresh reads; empty until set.
	URL string `json:"url"`
	// RefreshedAt is when the stored copy was read; null before the first
	// refresh.
	RefreshedAt *time.Time `json:"refreshed_at"`
	// SourceURL is the link the stored copy was read from. When it differs
	// from URL, the link changed and the copy is stale until a refresh.
	SourceURL  string                     `json:"source_url"`
	Pages      []store.ChatHackerpackPage `json:"pages"`
	TotalChars int                        `json:"total_chars"`
	// Warnings name pages a refresh could not read; the rest were saved.
	Warnings []string `json:"warnings"`
}

// The link is a public Notion page; notion.ParsePageURL refuses anything
// else, so the server never fetches an arbitrary URL.
type ChatHackerpackURLPayload struct {
	URL string `json:"url" validate:"max=2000"`
}

// getChatHackerpackHandler returns the assistant's copy of the hackerpack.
//
//	@Summary		Get the assistant's hackerpack (Super Admin)
//	@Description	Returns the saved Notion link and the hackerpack pages as text, as the hacker assistant reads them, from the last manual refresh
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatHackerpackResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/hackerpack [get]
func (app *application) getChatHackerpackHandler(w http.ResponseWriter, r *http.Request) {
	app.writeChatHackerpack(w, r, nil)
}

// updateChatHackerpackURLHandler saves the hackerpack's Notion link.
//
//	@Summary		Set the hackerpack's Notion link (Super Admin)
//	@Description	Saves the public Notion page (notion.site or notion.so) the hacker assistant reads the hackerpack from. Blank clears it. The assistant keeps its current copy until the next refresh.
//	@Tags			superadmin/chat
//	@Accept			json
//	@Produce		json
//	@Param			hackerpack	body		ChatHackerpackURLPayload	true	"Notion link"
//	@Success		200			{object}	ChatHackerpackResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/hackerpack [put]
func (app *application) updateChatHackerpackURLHandler(w http.ResponseWriter, r *http.Request) {
	var payload ChatHackerpackURLPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	link := strings.TrimSpace(payload.URL)
	if link != "" {
		if _, err := notion.ParsePageURL(link); err != nil {
			app.badRequestResponse(w, r, errors.New("enter the link of a public Notion page (notion.site or notion.so)"))
			return
		}
	}

	if err := app.store.Settings.SetChatHackerpackURL(r.Context(), link); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeChatHackerpack(w, r, nil)
}

// refreshChatHackerpackHandler re-reads the hackerpack from Notion.
//
//	@Summary		Refresh the assistant's hackerpack text (Super Admin)
//	@Description	Reads the saved Notion link, and every page and database row under it, as plain text and saves it for the hacker assistant. Nothing is re-read on its own; run this after editing the hackerpack or changing the link. Pages that can't be read come back as warnings and the rest are saved; if nothing can be read, the previous copy is kept and the response is 502.
//	@Tags			superadmin/chat
//	@Produce		json
//	@Success		200	{object}	ChatHackerpackResponse
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Failure		502	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/chat/hackerpack/refresh [post]
func (app *application) refreshChatHackerpackHandler(w http.ResponseWriter, r *http.Request) {
	link, err := app.store.Settings.GetChatHackerpackURL(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if link == "" {
		app.badRequestResponse(w, r, errors.New("save the hackerpack's Notion link first"))
		return
	}
	ref, err := notion.ParsePageURL(link)
	if err != nil {
		app.badRequestResponse(w, r, errors.New("the saved hackerpack link is not a public Notion page"))
		return
	}

	// Otherwise a slow crawl still saves, but the super admin gets a dropped
	// connection in place of the result.
	if err := http.NewResponseController(w).SetWriteDeadline(time.Now().Add(chatHackerpackWriteTimeout)); err != nil {
		app.requestLogger(r).Warnw("could not extend write deadline for hackerpack refresh", "error", err)
	}

	ctx, cancel := context.WithTimeout(r.Context(), chatHackerpackRefreshTimeout)
	defer cancel()

	// A crawl that fails part way returns the pages it read with the error,
	// so those are kept.
	pages, crawlErr := (&notion.Client{HTTP: app.notionClient}).Crawl(ctx, ref)
	warnings := []string{}
	if crawlErr != nil {
		app.requestLogger(r).Warnw("hackerpack refresh incomplete", "pages", len(pages), "error", crawlErr)
		for _, line := range strings.Split(crawlErr.Error(), "\n") {
			if line = strings.TrimSpace(line); line != "" {
				warnings = append(warnings, line)
			}
		}
	}

	hackerpack := &store.ChatHackerpack{
		RefreshedAt: time.Now().UTC(),
		SourceURL:   link,
		Pages:       []store.ChatHackerpackPage{},
	}
	for _, page := range pages {
		text := strings.TrimSpace(page.Text)
		if text == "" {
			continue
		}
		hackerpack.Pages = append(hackerpack.Pages, store.ChatHackerpackPage{
			Title: strings.TrimSpace(page.Title),
			URL:   page.URL,
			Text:  text,
		})
	}

	if len(hackerpack.Pages) == 0 {
		app.requestLogger(r).Errorw("hackerpack refresh read nothing", "error", crawlErr)
		writeJSONError(w, http.StatusBadGateway, "couldn't read the hackerpack from Notion; the previous copy was kept. Check that the page is published to the web.")
		return
	}

	if err := app.store.Settings.SetChatHackerpack(r.Context(), hackerpack); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeChatHackerpack(w, r, warnings)
}

// writeChatHackerpack answers with the saved link and the stored copy.
func (app *application) writeChatHackerpack(w http.ResponseWriter, r *http.Request, warnings []string) {
	link, err := app.store.Settings.GetChatHackerpackURL(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	hackerpack, err := app.store.Settings.GetChatHackerpack(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := ChatHackerpackResponse{
		URL:      link,
		Pages:    []store.ChatHackerpackPage{},
		Warnings: warnings,
	}
	if response.Warnings == nil {
		response.Warnings = []string{}
	}
	if hackerpack != nil {
		refreshedAt := hackerpack.RefreshedAt
		response.RefreshedAt = &refreshedAt
		response.SourceURL = hackerpack.SourceURL
		response.Pages = hackerpack.Pages
		for _, page := range hackerpack.Pages {
			response.TotalChars += len(page.Text)
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}
