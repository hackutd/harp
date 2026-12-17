# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**HARP** (Hackathon Administration & Resources Platform) — a hackathon management system built so any school can run it. Go backend + React frontend. Supports hacker applications, admin review/grading workflows, and super-admin configuration.

One frontend lives under `client/`:

- `client/web/` — the year-round application/review SPA (Vite + React). Built into the Go container and served from `/`.

The public marketing site lives in a **separate repository** (`hackutd/harp-marketing`). It is redesigned per hackathon, deployed independently to Vercel, and consumes `/v1/public/*` with an API key. It is not part of this repo or the Docker build.

Local dev ports: backend `8080`, portal `3000`. Port 3000 is pinned for the portal by `FRONTEND_URL` and the SuperTokens `WebsiteDomain`, so the marketing site takes 3001 when run alongside.

## Working Style

- **Fix the code, don't build a test rig.** Diagnose from the source, make the change, and hand it back. The maintainer runs the app and verifies visually themselves.
- Do not scaffold throwaway harness pages, mock-API entry points, or browser-automation scripts inside this repo to prove a UI change works.
- Existing checks are enough: `task test` for Go, `npm run build` / `npm run lint` for the portal.

## Commands

### Backend (Go)

| Command                            | Description                                |
| ---------------------------------- | ------------------------------------------ |
| `air`                              | Start backend with hot reload (port 8080)  |
| `go build -o ./tmp/main ./cmd/api` | Build the API binary                       |
| `task test`                        | Run all Go tests (`go test -v ./...`)      |
| `task gen-docs`                    | Generate Swagger docs (gitignored)         |
| `task migrate-up`                  | Apply all DB migrations                    |
| `task migrate-down`                | Roll back one migration                    |
| `task migrate-goto -- <version>`   | Migrate up or down to a specific version   |
| `task migrate-create -- <name>`    | Create a new migration                     |
| `task seed`                        | Run DB seed script                         |
| `task setup-hooks`                 | Configure git hooks (run once after clone) |
| `docker-compose up -d`             | Start PostgreSQL                           |
| `staticcheck ./...`                | Run static analysis (checked in CI)        |

Note: `docs/docs.go` is generated and gitignored, never committed. `air` runs `task gen-docs` as a pre-command on every rebuild, and the Dockerfile and CI generate it before building. swag is a `tool` in `go.mod` (`go tool swag`), so it needs no separate install. Without it, everything still builds (the committed `docs/doc.go` keeps the package importable) but `/v1/swagger/` has no spec.

### Frontend (`client/web/`)

| Command                 | Description                              |
| ----------------------- | ---------------------------------------- |
| `npm run dev`           | Start Vite dev server (port 3000)        |
| `npm run build`         | TypeScript check + Vite production build |
| `npm run lint`          | Run ESLint                               |
| `npm run format`        | Auto-format with Prettier                |
| `npm run format:check`  | Check formatting (runs in CI)            |
| `npm test`              | Run Vitest unit tests once (runs in CI)  |
| `npm run test:watch`    | Run Vitest in watch mode                 |
| `npm run test:coverage` | Run Vitest with a coverage report        |

Unit tests sit beside their source as `<name>.test.ts(x)`; conventions are in `client/web/README.md`.

### Dev Tool Prerequisites

`air`, `task` (Taskfile runner), `migrate` CLI (golang-migrate) — install via `go install`. swag (Swagger codegen) runs as `go tool swag` from `go.mod`. `staticcheck` is also used in CI.

## Architecture

### Backend (Go + Chi)

- **Entry point:** `cmd/api/main.go` — loads config, `cmd/api/api.go` — Chi router setup in `mount()`
- **Database:** PostgreSQL 16.3, raw SQL (no ORM), repository pattern in `internal/store/`
- **Auth:** SuperTokens (Passwordless magic link + Google OAuth), initialized in `internal/auth/`
- **Middleware chain:** RequestID → ClientIP → Logger → Recoverer → CORS → SuperTokens → RateLimiter (`/v1` only) → Hackathon (`/v1` only) → AuthRequired → RequireRole
- **Rate limiting:** keyed by SuperTokens user ID when the request carries a verified session (`RATELIMITER_REQUESTS_COUNT`), falling back to client IP otherwise (`RATELIMITER_IP_REQUESTS_COUNT`, larger because a whole venue shares one NAT). Signed-in photo routes (`GET /v1/directory/{userID}/photo`, `GET /v1/hardware/items/{itemID}/photo`, `GET /v1/users/me/photo`) draw on their own per-user bucket, six times larger, since one directory or hardware page loads dozens. The client IP is the peer (TCP address, or `CLIENT_IP_TRUSTED_PROXIES` hops into `X-Forwarded-For`, default 1 on Cloud Run), replaced by `CLIENT_IP_HEADER` (default `CF-Connecting-IP`) only when the peer is in `CLIENT_IP_HEADER_TRUSTED_CIDRS` (default Cloudflare's ranges); other forwarded headers are ignored. Static assets and `/auth/*` are never limited. `POST /v1/chat` also has its own per-user hourly question budget, set on the super admin Chatbot page (0 turns the assistant off); like the others it is in memory, per instance.
- **Hackathons:** one database holds every hackathon (`hackathons`, exactly one `is_current`). `HackathonMiddleware` pins each `/v1` request to the current one with `store.WithHackathon`; store calls without a pinned context (background jobs, auth hooks) use the current one. Data that belongs to a hackathon carries `hackathon_id`; user data (`users`, push subscriptions, directory cards) is shared. Being moved over one area at a time: so far `settings`, `applications` (reviews and decision release items follow theirs), `walk_ins` and `decision_releases` are scoped, and every query joining `applications` or `walk_ins` matches the request's hackathon. Their old `UNIQUE (key)`/`UNIQUE (user_id)` and the `current_hackathon_id()` default stay until a second hackathon can be created, so the previous release keeps working while migrations are applied. A query names the hackathon as `@hackathon_id` and runs through `bindHackathon` (`internal/store/hackathon_scope.go`), which binds it as one more parameter. Until every area is scoped, never create a second hackathon
- **Roles (hierarchical):** `hacker` (1) < `admin` (2) < `super_admin` (3). `super_admin` is global; `admin` and `sponsor` belong to one hackathon (`hackathon_roles`, no row = hacker). `users.role` mirrors the current hackathon's role (or `super_admin`) and is what every role check reads; only `UsersStore.UpdateRole` and `Create` write roles, and they keep the two in step. `sponsor` sits outside the hierarchy (level 0): it only reaches `/v1/sponsor/*` via `RequireSponsorMiddleware`, which re-checks the `sponsor_access` allowlist (email or domain + expiry) on every request. A first sign-in matching an active entry is created as `sponsor`
- **JSON envelope:** Success: `{"data": ...}`, Error: `{"error": "..."}`
- **Pagination:** Cursor-based with base64-encoded JSON cursors
- **Migrations:** SQL files in `cmd/migrate/migrations/`, managed with `golang-migrate`

#### Migration Naming Convention

Format: `{6-digit-number}_{action}_{subject}.{up|down}.sql`

- `create` — foundational schema objects (infrastructure, core tables, initial types)
- `add` — new features, tables, columns, or triggers added after initial setup
- `alter` — modifications to existing schema objects
- `seed` — initial/default data insertion

Each migration must be isolated to one concern — one table, one type, or one logical operation. Triggers and indexes stay with their parent table. Enum types get their own migration, separate from the table that uses them.

#### Go Handler Pattern

Handlers are methods on `*application`:

- Get user: `getUserFromContext(r.Context())`
- Parse body: `readJSON(w, r, &payload)`, validate: `Validate.StructCtx(r.Context(), payload)`
- Success: `app.jsonResponse(w, http.StatusOK, data)` — wraps in `{"data": ...}`
- Errors: `app.internalServerError`, `app.badRequestResponse`, `app.notFoundResponse`, `app.forbiddenResponse`, `app.conflictResponse`, `app.unauthorizedErrorResponse`
- Query timeout: `context.WithTimeout(ctx, store.QueryTimeoutDuration)` (5s)
- Store errors: check `store.ErrNotFound` and `store.ErrConflict` via `errors.Is()`

#### Go Testing Pattern

Tests live in `cmd/api/` (`_test.go` files, same package as handlers):

- `newTestApplication(t)` — creates app with `storemock.New()` (testify mocks generated by mockery into the gitignored `internal/store/storemock/mock_store.go`; run `task gen-mocks` after cloning and after changing a store interface). Generated mocks pass `ctx`, so store expectations start with `mock.Anything`
- `executeRequest(req, mux)` — sends request through full router
- `setUserContext(req, user)` — injects user into context (bypasses auth)
- Helper constructors: `newTestUser()`, `newAdminUser()`, `newSuperAdminUser()`
- SuperTokens must be initialized even for handler tests (`initTestSuperTokens`)

#### Internal Packages

- `internal/store/` — repository pattern, all DB queries
- `internal/env/` — typed env var helpers (`GetString`, `GetInt`, `GetBool`, `GetRequiredString`)
- `internal/db/` — PostgreSQL connection setup (pgx)
- `internal/mailer/` — SendGrid email with embedded Go templates
- `internal/auth/` — SuperTokens init, user creation from session
- `internal/ratelimiter/` — fixed-window rate limiter (one instance per user-ID bucket, one per IP bucket, one for the chat question budget)
- `internal/notion/` — reads public Notion pages (the hackerpack) as plain text through the notion.site viewer's own endpoints, for the hacker chat assistant
- `internal/logger/` — Zap logger (dev/prod modes based on `ENV`)

### Frontend (React 19 + TypeScript + Vite)

- **UI:** Tailwind CSS v4 + shadcn/ui (New York style, Radix-based, Tabler icons via `@tabler/icons-react`)
- **Routing:** React Router v7, guards in `shared/auth/guards/`
- **State:** Zustand — global stores in `shared/stores/`, page-local stores co-located in page directories
- **Forms:** React Hook Form + Zod validation
- **Auth client:** `supertokens-auth-react`

### Public content API (consumed by the marketing site)

The marketing site is a **separate repository** (for 2026, `hackutd/zero-day-2026`, Next.js). It is not built, tested, or deployed from here. What matters in this repo is the contract it depends on:

- `/v1/public/{schedule,sponsors,faq,tracks}` sits behind `APIKeyMiddleware` (`cmd/api/api.go`), which compares an `X-API-Key` header against `PUBLIC_API_KEY`. These routes need no user session but are **not** unauthenticated — the key is a shared secret.
- The marketing repo's `lib/types.ts` mirrors the Go structs in `internal/store/`. That coupling now spans two repositories and nothing here will catch a drift: **changing the shape of a `/v1/public/*` response is a breaking change for the marketing site**, so update it in the same sitting.
- `/v1/public/sponsors` comes back grouped by tier in the admin-set tier order (unlisted tiers last), then by `display_order`; the site makes one section per tier in arrival order. Sponsors marked `hidden` are left out.
- Challenge tracks live on sponsors: a sponsor has one optional challenge (`challenge_title`, `challenge_statement`, `challenge_resources_url`, up to 10 `challenge_prizes`), edited in the admin sponsor form, and has it iff the title is set. `/v1/public/tracks` keeps its old shape but is built from them: one track per sponsor with a challenge, hidden ones included (HackUTD's own prizes are hidden sponsor rows), in sponsor wall order, with `id` the sponsor's, `sponsor_name` its name, `description` the statement, `resources_url` the link, `organizer` true for hidden rows, and `display_order` the track's position (the site sorts by it alone).
- Sponsor logos are referenced by `logo_url`, a versioned link to the keyless `/v1/public/sponsors/{id}/logo` route (tracks use their sponsor's); the bytes are never inlined. The admin lists link logos the same way.

### Temporary: CTF check-in (remove after November 15, 2026)

Hackathon-specific and **must be deleted after November 15, 2026**. `POST /v1/ctf/check-in` lets the CTF backend ask whether an email has a check-in scan. It reads only, uses its own `X-CTF-API-Key` header checked against `HARP_SHARED_SECRET` (empty disables it), and answers `{"checked_in": bool}` without the `data` envelope. To remove it: delete `cmd/api/ctf.go` and `cmd/api/ctf_test.go`, the route and `ctfSharedSecret` in `cmd/api/api.go`, the env read in `cmd/api/main.go`, the `.env.example` block, this section and the route line below, unset `HARP_SHARED_SECRET` on Cloud Run, then run `task gen-docs`.

### Frontend-Backend Connection

Vite dev server proxies `/v1/*` and most `/auth/*` to Go backend (port 8080). Frontend auth routes (`/auth/callback`, `/auth/verify`, `/auth/callback/google`) are excluded from proxy.

## Frontend Conventions

### Path Aliases

`@/*` → `./src/*`, also `@/components/*`, `@/shared/*`, `@/layouts/*`, `@/pages/*`

### Import Boundaries

The layer rules are a convention, not lint-checked:

- `shared/` can only import from `shared/`
- `components/` can import from `shared/`, `components/`
- `layouts/` can import from `shared/`, `components/`, `pages/` (for shared admin components in `pages/admin/_shared/`)
- `pages/` can import from anything

ESLint's `no-restricted-imports` enforces these two:

- **Blocked imports:** `@/lib/*`, `@/hooks/*`, `@/stores/*`, `@/features/*` — use `@/shared/*` instead
- Deep imports into `@/shared/auth/*/*` are blocked — use barrel export from `@/shared/auth`

### Key Patterns

- **API client:** All HTTP through `shared/lib/api.ts` (`getRequest<T>`, `postRequest<T>`, etc.) — never use `fetch` directly. Returns `ApiResponse<T>` with `{ status, data?, error? }`. All requests include `credentials: "include"`.
- **Page structure:** Page-specific stores, api modules, types, and components are co-located within the page directory (e.g., `pages/admin/applicants/{store,api,types,components}/`)
- **Admin shared components:** `pages/admin/_shared/` for sidebar, nav components shared across admin pages
- **shadcn/ui components:** Live in `components/ui/` — do not duplicate or add competing UI libraries

### ESLint Rules

- `eslint-plugin-simple-import-sort` enforces import ordering
- Unused variables must be prefixed with `_`
- TypeScript strict mode enabled

## CI Pipeline

Runs on every push/PR to `main` (`.github/workflows/audit.yaml`):

- **Path filter (`changes`):** on PRs, Go jobs run only when Go/backend files change and `frontend-audit` only when `client/web/` changes; skipped jobs count as passed. Pushes to `main` run everything. A new push to a PR cancels its previous run.
- **Go tests (`backend-audit`):** `go test -race ./...`
- **Go lint (`backend-lint`):** migration naming check, gofmt check, `go mod verify`, `go vet`, `staticcheck`, `govulncheck`, Swagger generation (`swag init` must succeed and `swag fmt` must leave no diff)
- **DB (`db-integration`):** throwaway Postgres 16.3 service container; migrations `up` → `down -all` → `up`, then the store and `internal/db` integration tests with `HARP_TEST_DSN` set
- **Image (`docker-build`):** builds the production `Dockerfile` without pushing
- **Portal (`frontend-audit`):** `npm run format:check`, `npm run lint`, `npm run build`, `npm audit --audit-level=high`, `npm run test:reviews`, `npm run test:applications`, `npm run test:auth`, `npm test` (Vitest)

PRs that change `cmd/migrate/migrations/` also get a reminder comment (`.github/workflows/migration-reminder.yaml`) to apply the migration to staging before merging and to prod before the release.

## Deployment & Infrastructure

- **CI:** GitHub Actions (`.github/workflows/audit.yaml`) runs on every push/PR to `main` — jobs: `changes`, `backend-audit`, `backend-lint`, `db-integration`, `docker-build`, `frontend-audit` (portal)
- **CD:** Google Cloud Build → Google Cloud Run, two triggers (in GCP, not in repo):
  - **Staging:** every push to `main` deploys `harp-staging` (`https://harp-staging.hackutd.co`)
  - **Prod:** a release tag `vX.Y.Z` deploys `harp` (`https://harp.hackutd.co`). Merging the release-please PR creates the tag, so **a merge to `main` is not live in prod until the next release**
- **Staging:** `ENV=staging`, real data on a Neon branch of prod (refresh with `neon branches reset staging --parent`), separate SuperTokens, Google OAuth client, GCS bucket and VAPID keys, its own SendGrid key (`STAGING_SENDGRID_API_KEY`, which **really delivers**), behind Cloudflare Access (`@acmutd.co`). **Never give staging any prod credential, and don't bulk-send from it** — it holds real hacker emails and push subscriptions. Details in the `deployment` skill
- **Migrations:** never run by a deploy. Apply to staging before merging the PR, and to prod before merging the release PR. The server refuses to start on a database behind (or dirty on) the newest migration in its build (`db.SchemaBehind`), so a release that goes out first fails its deploy and the previous revision keeps serving
- **Container:** Multi-stage `Dockerfile` — builds frontend (Node 22), builds Go binary, runs from `scratch` image on port 8080. Frontend is compiled at build time and served as static files
- **Database:** Neon DB (managed PostgreSQL); branch `production` for prod, child branch `staging` for staging
- **File Storage:** Google Cloud Storage (GCS)
- **Auth:** SuperTokens (self-hosted or managed, free tier: 5,000 MAUs) — Passwordless + Google OAuth
- **Email:** SendGrid, each service with its own key. SMTP takes over whenever `EMAIL_HOST` is set. Custom emails carry an unsubscribe link from the service's SendGrid unsubscribe group (`SENDGRID_UNSUBSCRIBE_GROUP_ID`); every other email ignores unsubscribes
- **Marketing site:** its own repository (`hackutd/harp-marketing`) and its own Vercel project — not part of this repo or the Cloud Run deploy

## Git Conventions

- **Commit messages:** Use [Conventional Commits] format (e.g., `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`)
- Keep commit messages short (subject line under 72 characters)
- **Never** include `Co-Authored-By` lines in commit messages
- Run `task setup-hooks` once after cloning to enable the local `commit-msg` hook that validates Conventional Commits
- PR titles are validated in CI (`.github/workflows/conventional-commits.yaml`) and must follow Conventional Commits, since the squash-merge commit (and release-please) uses the PR title

## API Routes

**Auth:** `GET /v1/auth/check-email`, `GET /v1/auth/me`
**Unauthenticated:** `POST /v1/referrals/{code}/visit` (counts a landing on a `/?s=<code>` referral link; rate-limited by IP), `GET /v1/tickets/{applicationID}` (the name printed on the ticket, first name and event dates, for the public `/ticket/{id}` page a shared `/t/{id}` link redirects to; 404 unless the released decision is accepted)
**Hacker:** `GET|PATCH /v1/applications/me`, `POST /v1/applications/me/submit`, `GET /v1/points-config`, `DELETE /v1/users/me`, `PATCH /v1/users/me/theme` (light/dark portal theme, any role; defaults to dark), `GET|PUT|DELETE /v1/users/me/photo`, `POST /v1/users/me/photo-upload-url` (one profile photo, shown on the profile and in the sidebar; falls back to the Google picture), `GET /v1/schedule/tags` (any role: schedule tag names with a color key from the portal palette in `shared/lib/schedule-colors.ts`), `GET /v1/chat/status` (whether the assistant is on: `GEMINI_API_KEY` and `CHAT_MODEL` set (or the demo, which needs no model and answers every typed question with a fixed reply), the Chatbot page's switch on and a budget above 0; the portal hides the chat otherwise. Also the caller's `remaining` questions and `reset_at`, both null when no window is open, read without spending any), `POST /v1/chat` (Gemini `generateContent`, answering only from the hackerpack text and the Chatbot page's facts, which win where they disagree; sponsors get 403. Every user turn in the request is checked against the prompt-injection phrases in `cmd/api/chat_guard.go`, without a model call: a first match is refused with 422 and a warning, and a second within 12 hours blocks the account for 12 hours (both recorded in `chat_blocks`); a blocked account gets 403 with `Retry-After`, and `/chat/status` carries `blocked_until` plus the starter questions. Starters, and the portal's built-in "what's on now and next" answered from `/v1/schedule`, never reach the model or the hourly budget)
**Directory (confirmed RSVPs, promoted walk-ins, organizers, and sponsors with active access; cards carry an Organizer or "Sponsor · Company" badge):** `GET /v1/directory/status` (any role; drives the nav item, request badge and the one-time welcome), `GET /v1/directory` (`offset`/`limit` pages, 40 members by default and at most 60, of members who saved a card with a display name and aren't hidden by themselves or an admin, shuffled by a per-session `seed` and filtered server-side by `q`, `tab` (`booth` for a sponsor: hackers who shared at their booth), and repeated `role`/`company`/`pace`/`teammates`/`interest`; your own card comes separately as `me`, with the listed count and sponsor companies; organizers also see hidden cards; Discord, taken from the RSVP's `discord_username` or set on the card when there's no RSVP, and contacts are filled only for yourself and accepted connections), `GET /v1/directory/{userID}` (one card, for links to someone off the current page), `GET /v1/directory/teams` (the read-only Teams tab, refused to sponsors: every team, the caller's own first and then open ones, 12 a page by `offset`, searched by `q` on the team name or a listed member's display name; members come through the directory's own visibility rules, so a hidden or missing card only counts toward `size`, and `full` counts unanswered invites like the cap), `GET /v1/directory/{userID}/photo` (`size=thumb` for a copy at most 480x600, made on first request and stored beside the photo; list cards carry it as `photo_thumb_url`), `PUT /v1/directory/{userID}/hidden` (admin; hackers and sponsors only, never organizers), `GET|PUT /v1/directory/me` (pace and teammates for hackers, a title for everyone else; a sponsor's save records their company in `sponsor_id`, so the card outlives their access), `PUT /v1/directory/me/hidden` (hide your own card; saved at once), `POST /v1/directory/me/welcomed`, `POST /v1/directory/{userID}/connect` (asking someone who already asked you connects you; at most 50 unanswered), `POST /v1/directory/connections/{id}/accept|decline` (declining is silent: the requester keeps seeing "Requested"), `DELETE /v1/directory/connections/{id}`, `GET /v1/directory/sponsors/{sponsorID}` (a booth page, opened from the booth's `/s/<sponsorId>` QR), `PUT|DELETE /v1/directory/sponsors/{sponsorID}/share` (hackers only; a booth share counts as sponsor-portal consent for that sponsor alone). Requests and acceptances go to a hacker recipient's notification feed (`user_notifications`, merged into `/v1/notifications/feed`) and their devices by push; organizers and sponsors only get the badge count on their Directory nav item (sponsors use it at `/sponsor/directory`)
**Hardware (hackers who pass the directory's RSVP rule, and organizers; filing a request also needs a check-in scan and requests open):** `GET /v1/hardware` (visible items with what's left of each, the request form, the caller's team requests, whether they can request, and `max_open_requests`; hardware notifications link to `/app/hardware/requests?request=<id>`, the team's requests page, which scrolls to and marks that card), `POST /v1/hardware/requests` (items and the form's answers, filed for the caller's team as it stands; a caller with no team gets one of their own), `POST /v1/hardware/requests/{id}/cancel` (any teammate, before pickup), `GET /v1/hardware/items/{id}/photo` (any signed-in user). A team can have at most three pending or held requests at once (409 past that); refusals name their reason (requests closed, not checked in, RSVP not confirmed). An approval holds the items for one hour (`pickup_by`); a lapsed hold counts as free again and the request reads as expired, and a once-a-minute sweep (`runHardwareLapseSweeper`, claim in one statement via `lapse_notified_at`) tells the team their window passed. Changing a hold that is still live notifies the team without another email. Held, out, given (consumables) and missing (closed without coming back) are derived from `hardware_request_lines`, never stored, and approve and checkout lock the item rows so two desks can't hand out the same unit
**3D prints (same gate as hardware; sending a print also needs a check-in scan and prints open, a switch separate from hardware requests):** `GET /v1/prints` (the team's prints, each queued one with how many are ahead of it and `est_start_at`, when it should start: each queued print in order takes the first printer in service to come free, running prints come off at their estimate, and every print takes the average estimate, 60 minutes before the desk has entered any; the print form, the bed size, and each printer by name as printing, idle or offline, never whose print is on it; the print form shows them as tiles and marks the one running the team's print as theirs), `POST /v1/prints/upload-url` (a signed PUT for one STL, `model/stl` sent with `Content-Encoding: gzip`, at most 50 MB gzipped, plus a signed PUT for a PNG of the model beside it at `<same name>.png`, which the browser draws from the picker's 3D preview; the bucket's CORS must allow `Content-Encoding`), `POST /v1/prints` (the uploaded path, copies 1-4 and the form's answers, filed for the caller's team like hardware; the STL is read back from GCS, unzipped and capped at 50 MB, and parsed for its triangle count and bounding box, refused unless it is a valid binary or ASCII STL; the stored file is never rewritten, so the desk's `GET /v1/admin/prints/{id}/file` downloads exactly what was sent, passing the stored gzip through as is; 409 once the team has two prints in motion), `POST /v1/prints/{id}/file` (any teammate re-uploads a print the desk sent back, with an optional `message` to the desk; it returns to review and keeps its place), `POST /v1/prints/{id}/reply` (the same answer as a message alone, keeping the file; either way the note lands in `team_message` for the desk, and a re-upload without one clears it), `POST /v1/prints/{id}/cancel` (before printing), `GET /v1/prints/{id}/preview` (the PNG of the model for the print's card, every status included; served only if it decodes as a PNG, 404 when the browser couldn't draw one). The queue orders by `created_at` (first sent, first printed); a retried print goes back in at that place. One unique index allows one `printing` job per printer. Every step notifies the whole team with a link that opens that print's card (`/app/hardware/requests?print=<id>`); changes, rejection and a finished print also email through the editable `print_changes_requested`, `print_rejected` and `print_ready` templates
**Teams (hackers who pass the directory's RSVP rule; at most 4 people, unanswered invites included; everyone on a team is equal):** `GET /v1/teams/me` (the caller's team or null, the invites waiting on them and `max_team_size`; every team route answers with this), `POST /v1/teams` (create, the caller its one member; names are unique ignoring case, 2-32 characters), `PUT /v1/teams/me` (rename), `POST /v1/teams/me/leave` (the only way off a team: nobody removes a teammate), `POST /v1/teams/me/invites` (by Harp email, invitee under the RSVP rule; a caller with no team gets one first; push, feed and the editable `team_invite` email, at most once an hour from the same inviter to the same person, so cancelling and re-inviting can't flood an inbox), `DELETE /v1/teams/me/invites/{id}`, `POST /v1/teams/invites/{id}/accept` (moves the caller off their old team, deleted if emptied, and drops their other invites; the team is told), `POST /v1/teams/invites/{id}/decline` (silent), `POST /v1/teams/me/photo-upload-url`, `PUT|DELETE /v1/teams/me/photo`. Hardware requests, prints and per-team codes record `team_id` plus who was on it then (`*_members`, `member_ids`), so history stays put when people move; whoever is on the team now also sees, and can cancel, what it filed, since it counts toward their caps. The team name shows on directory cards, the profile, and the desks' cards. Invites wait on the dashboard and the profile
**Sponsor codes (checked-in hackers; a sponsor's `code_pools` row gives one code per hacker or per team, at once or after approval):** `GET /v1/codes` (each pool as the caller sees it: whether codes are left, their or their team's code, their latest request and the form; empty before check-in), `POST /v1/codes/{sponsorID}/claim` (instant pools, first come first served via `SKIP LOCKED`; claiming again returns the same code; 409 when none are left), `POST /v1/codes/{sponsorID}/requests` (the pool's form, for the caller's team in a per-team pool; refused while the team holds a code or has one waiting). Organizers review at `GET /v1/admin/code-requests` (`status` tab and `q`; `repeat_emails` names members who were on another request to the same sponsor, a warning never a block) and `POST /v1/admin/code-requests/{id}/approve|reject` (`note`; approval takes the next free code and pushes and emails every member through the editable `code_approved` template; rejection only pushes). Only super admins see codes: `GET|POST /v1/superadmin/code-pools`, `PUT|DELETE /v1/superadmin/code-pools/{sponsorID}` (once a code is handed out, delete is refused and the pool can't switch between one per hacker and one per team), `GET|PUT /v1/superadmin/code-pools/{sponsorID}/schema` (the request form), `POST /v1/superadmin/code-pools/{sponsorID}/codes` (pasted or CSV codes, at most 10,000 per upload, repeats skipped)
**Admin:** `GET /v1/admin/settings/priority-deadline` (null when unset; drives the Priority badge), `GET /v1/admin/applications`, `GET /v1/admin/applications/stats`, `GET /v1/admin/applications/{id}`, `GET /v1/admin/applications/{id}/notes`, `GET /v1/admin/reviews/pending`, `GET /v1/admin/reviews/completed`, `GET /v1/admin/reviews/leaderboard`, `POST /v1/admin/reviews/claim`, `PUT /v1/admin/reviews/{id}`, `GET /v1/admin/scans/types`, `POST /v1/admin/scans` (`user_id` plus `key`, the `k` signature from the person's QR link `/u/<id>?k=<key>`; a code HARP didn't sign is refused, so a user ID read off the directory can't be turned into a working code. A recorded scan returns the person's name and photo for staff to check against the face, and `under_18` when their application gives an age under 18 (the age when they applied, so staff check ID). Only hackers are scanned: a sponsor's or organizer's code is refused for every type. A walk-in scan refuses anyone checked in, already queued or able to check in, and queues everyone else, accepted hackers whose RSVP keeps them out of check-in included (they turn waitlisted until promoted, and promotion exempts them from every RSVP check); other non-check-in scans need the person checked in and still accepted. Refusals name the person, and the portal colours them by status: 409 is a repeat, other 4xx a refusal), `GET /v1/admin/scans/user/{userID}`, `GET /v1/admin/scans/stats`, `POST /v1/admin/scans/rebalance-stats`, `GET|PUT /v1/admin/sponsors/tier-order` (the order of tier sections on the public site; tiers themselves are free text typed on the sponsor), `POST|PUT|DELETE /v1/admin/schedule/tags[/{id}]` (behind the admin schedule edit toggle; events store tag names, so a rename or delete is carried onto every event using the tag), `GET|POST /v1/admin/hardware/items`, `PUT|DELETE /v1/admin/hardware/items/{id}` (delete is refused while a pending, held or lent-out request names the item; otherwise it also comes off closed requests, deleting any left empty), `PUT|DELETE /v1/admin/hardware/items/{id}/photo`, `GET /v1/admin/hardware/requests` (`status` tab: pending, held, expired, out, closed or all; `q` searches teammates' names and emails), `POST /v1/admin/hardware/requests/{id}/approve|reject|checkout|return` (approve and reject notify and email every teammate through the editable `hardware_approved` and `hardware_rejected` emails, with the pickup time in the organizer's local time; checkout is refused without a collected driver's license and records whose license and its slot, never the number; returns can come in several trips, and `close` counts what's still out as missing), `POST /v1/admin/sponsors/tier-order/rename` (moves every sponsor in a tier and keeps its place; refused onto an existing tier. On-site interviews follow the names Title and Platinum, so the portal warns when a rename or tier change adds or removes them), `GET /v1/admin/teams` (`q` searches team names and members), `GET /v1/admin/prints` (`status` tab: review, changes, queue, printing, ready, done or all; `q` searches file names and teammates; also returns the printers and every job on one, for the desk's board), `GET /v1/admin/prints/{id}/file` (the STL exactly as uploaded, streamed chunked from GCS as the stored gzip when the client accepts it, so the browser unzips it to the original bytes; it and the team's picture route cache for good under `?v=` the job's `file_version`, the upload's random object name, which a fix replaces; for the preview and the slicer), `POST /v1/admin/prints/{id}/approve|changes|reject|start|retry|done|pickup` (`changes` needs a message; `start` needs `printer_id` and `est_minutes`, refused on a busy or offline printer), `GET|POST /v1/admin/printers`, `PUT|DELETE /v1/admin/printers/{id}` (delete refused while printing; switch it offline instead)
**Super Admin:** `GET /v1/superadmin/hackathons` (every hackathon, the current one first; name and dates from its own settings), `GET|PUT /v1/superadmin/settings/saquestions`, `GET|POST /v1/superadmin/settings/reviews-per-app`, `GET|POST /v1/superadmin/settings/review-assignment-toggle`, `GET|POST /v1/superadmin/settings/admin-schedule-edit-toggle`, `GET|PUT /v1/superadmin/settings/hardware-request-schema` (the hardware request form's questions, seeded and edited like the RSVP form), `GET|PUT /v1/superadmin/settings/hardware-requests-enabled` (closed by default), `GET|PUT /v1/superadmin/settings/print-request-schema`, `GET|PUT /v1/superadmin/settings/print-requests-enabled` (closed by default), `GET|PUT /v1/superadmin/settings/print-bed-size` (mm; the print form warns, never refuses, a model that won't fit), `GET|PUT /v1/superadmin/settings/priority-deadline` (GET/PUT also return per-status counts of applications submitted by it), `POST /v1/superadmin/applications/assign`, `PATCH /v1/superadmin/applications/{id}/status`, `PATCH /v1/superadmin/applications/{id}`, `POST /v1/superadmin/applications/{id}/resume-upload-url`, `DELETE /v1/superadmin/applications/{id}/resume`, `PUT /v1/superadmin/settings/scan-types`, `POST /v1/superadmin/settings/points-name`, `GET|POST /v1/superadmin/settings/points-enabled`, `POST /v1/superadmin/scans/rebalance-stats`, `GET|POST /v1/superadmin/decisions/releases` (decision release waves; hackers only see released decisions), `GET /v1/superadmin/decisions/releases/preview`, `POST /v1/superadmin/decisions/releases/{id}/undo` (most recent release in effect only), `POST /v1/superadmin/emails/decisions` (released decisions only), `GET /v1/superadmin/emails/decisions/stats`, `GET|POST /v1/superadmin/emails/templates`, `GET|PUT|DELETE /v1/superadmin/emails/templates/{key}`, `GET /v1/superadmin/emails/templates/{key}/versions` (the Emails page: a saved template under a built-in key such as `decision_accepted` or `magic_link` replaces the bundled one in `internal/mailer/template/` for every send; any other key is a custom campaign, and only campaigns can be deleted. Each is a full HTML Go template, checked on save: the sign-in email must keep `{{.MagicLink}}` and falls back to the built-in if its saved template fails; a blank From name or Reply-to follows the hackathon's sender name and contact email, so every email replies to the contact email by default. Custom emails get an unsubscribe line before `</body>` at send time, unless the HTML already has `<%asm_group_unsubscribe_raw_url%>`), `POST /v1/superadmin/emails/preview` (renders with sample data; the keyless `GET /v1/public/email/banner.jpg` stands in for the inline banner), `POST /v1/superadmin/emails/test` (to yourself), `POST /v1/superadmin/emails/images/upload-url` (PNG, JPEG or GIF up to 2 MB, signed for GCS; returns the permanent keyless `GET /v1/public/email/assets/{id}` URL the image is served from, cached as immutable), `POST /v1/superadmin/emails/attachments/upload-url` (a PDF up to 5 MB; a template carries at most 3 in `attachments`, checked to exist on save and read from GCS once per server), `POST /v1/superadmin/emails/audience` (count and sample of who a send reaches: filter mode ANDs role, the status the hacker sees, RSVP, travel RSVP, checked in, scan types and walk-in; list mode takes pasted addresses, with or without an account), `GET /v1/superadmin/emails/audience/export.csv` (filter mode only; replaces the old applicant email export), `GET|POST /v1/superadmin/emails/sends` (sends the saved version of a custom email or the QR email, never a decision or sign-in email; skips anyone an earlier send of the template reached when asked; one send at a time, shared with decision emails), `GET /v1/superadmin/emails/sends/{id}/failures`, `GET /v1/superadmin/jury` (the last jury CSV import: tables, people, how many have an account, and the rows that don't), `POST /v1/superadmin/jury/import` (`csv`, the jury's participants export: a `Table` column, optional `Project`/`Devpost`, and any number of `Member N Email`/`Member N Name` pairs; `dry_run` only reports. It replaces the whole list in `jury_tables`, and everyone whose seat is new or changed gets the editable `jury_table` email whether or not they have an account, recorded as a send on the Emails page and sharing its one-at-a-time slot; those with an account also get a push and a feed entry. Accepted hackers see their tables on the home status card through `jury_tables` on `GET /v1/applications/me`, matched by email when read), `GET /v1/superadmin/walk-ins`, `POST /v1/superadmin/walk-ins/promote`, `POST /v1/superadmin/admit` (the settings Danger Zone door bypass: the hacker account with this email becomes accepted and released, RSVP-confirmed and checked in whatever its status was, and leaves the walk-in queue, so it passes every gate a checked-in hacker does; refused for organizers, sponsors and emails with no account, and sends no email), `GET|POST /v1/superadmin/referrals`, `PUT|DELETE /v1/superadmin/referrals/{id}`, `GET /v1/superadmin/referrals/{id}/signups`, `GET|PUT /v1/superadmin/chat/settings` (the hacker assistant's on/off switch, `enabled`, default on, and each user's questions per hour, 0 to 100, where 0 also turns it off; either can be sent alone), `GET|POST /v1/superadmin/chat/facts`, `PUT|DELETE /v1/superadmin/chat/facts/{id}` (the Chatbot page: one-sentence facts, up to 1000 characters each, that add to the hackerpack and win where they disagree), `GET|POST /v1/superadmin/chat/starters`, `PUT|DELETE /v1/superadmin/chat/starters/{id}` (at most 2 starter questions, each with a fixed answer; 409 past that), `GET /v1/superadmin/chat/blocks`, `DELETE /v1/superadmin/chat/blocks/{userID}` (accounts blocked for a second injection attempt, and lifting one early, which also clears the warning), `GET|PUT /v1/superadmin/chat/hackerpack` (the hackerpack's public Notion link in `chat_hackerpack_url`, separate from Hacker Links, plus the stored copy), `POST /v1/superadmin/chat/hackerpack/refresh` (reads that link, and every page and database row under it, as text into the `chat_hackerpack` setting with the link it came from; only on this manual refresh, never on a timer. Pages it can't read come back as warnings; if nothing can be read the previous copy stays and it answers 502)
**Sponsor (sponsor or super_admin preview):** `GET /v1/sponsor/config`, `GET /v1/sponsor/team` (everyone signed in for the same sponsor, with their directory card's name when it can be opened; the profile page's team tree), `GET /v1/sponsor/applicants` (non-draft applicants who ticked the consent checkbox chosen in settings; `filters` is a JSON array checked against the visible fields; `status` narrows to one review status, unreleased included, and the portal defaults it to accepted), `GET /v1/sponsor/applicants/{id}`, `GET /v1/sponsor/applicants/{id}/resume-url`, `GET|PUT /v1/sponsor/applicants/{id}/notes` (one note per recruiter, shared with their sponsor team; blank deletes), `PUT /v1/sponsor/applicants/{id}/star` (team-wide star; the list takes `starred=true`, and `booth=true` for hackers who shared at the sponsor's booth), `GET /v1/sponsor/applicants/export.csv`, `GET /v1/sponsor/applicants/resumes.zip` (streamed; both take `ids` for a bulk selection of up to 200). Notes and stars are read-only in a super admin preview
**Super Admin (sponsor portal):** `GET|POST /v1/superadmin/sponsor-access`, `PUT|DELETE /v1/superadmin/sponsor-access/{id}`, `GET|PUT /v1/superadmin/settings/sponsor-portal` (consent field + visible fields + interest answer; `interest=true` on the sponsor list/exports narrows to that answer submitted by the priority deadline, and is refused unless the sponsor has on-site interviews: a Title or Platinum tier, or the access entry's `onsite_interviews` special offer)
**CTF (`X-CTF-API-Key`, temporary — remove after November 15, 2026):** `POST /v1/ctf/check-in`
**Infra (Basic Auth):** `GET /v1/health`, `GET /v1/debug/vars`, `GET /v1/swagger/*`
