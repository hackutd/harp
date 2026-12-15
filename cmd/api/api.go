package main

import (
	"context"
	"errors"
	"expvar"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/hackutd/harp/internal/auth"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/ratelimiter"
	"github.com/hackutd/harp/internal/store"
	"github.com/supertokens/supertokens-golang/supertokens"
	httpSwagger "github.com/swaggo/http-swagger"
	"go.uber.org/zap"
	"golang.org/x/sync/singleflight"
)

type application struct {
	aiDetectorClient  *http.Client
	config            config
	store             store.Storage
	logger            *zap.SugaredLogger
	mailer            mailer.Client
	gcsClient         gcs.Client
	appleWalletPasses appleWalletPassGenerator
	// rateLimiter buckets requests by verified session user ID; ipRateLimiter
	// is the fallback for requests without one. Split so the shared-IP budget
	// (a venue full of hackers behind one NAT) can be tuned independently.
	rateLimiter   ratelimiter.Limiter
	ipRateLimiter ratelimiter.Limiter
	// photoRateLimiter is a signed-in user's separate, roomier budget for photo
	// redirects: one directory page asks for dozens of photos at once.
	photoRateLimiter ratelimiter.Limiter
	// inviteNotices lets a hacker push and email someone about a team invite
	// once an hour, so an invite-and-cancel loop can't flood their inbox.
	// shortcut: per server instance, so N instances allow N a hour; move it to the database if that is ever abused.
	inviteNotices ratelimiter.Limiter
	// sessionUserID resolves the SuperTokens user ID for a request without
	// requiring a session. Injected so tests can stub it.
	sessionUserID sessionUserIDResolver
	// startDemoSession signs a demo visitor in. Injected so tests can stub it.
	startDemoSession func(w http.ResponseWriter, r *http.Request, superTokensID string) error
	// rebuildDemo wipes and seeds the demo again, reporting false when a rebuild
	// is already running or just finished. Injected so tests can stub it.
	rebuildDemo      func(ctx context.Context) (bool, error)
	dispatcherCancel context.CancelFunc
	// pushClient is the HTTP client the dispatcher uses to reach push services.
	pushClient *http.Client
	// backgroundJobs tracks work handed off from a request to a goroutine
	// (e.g. decision email sends) so shutdown can drain it before exiting.
	backgroundJobs sync.WaitGroup
	// emailSendInFlight is set while a decision email run or an Emails page
	// send is going, so only one send runs at a time.
	emailSendInFlight atomic.Bool
	// emailAttachmentCache holds email attachment PDFs by ID, read from
	// storage once; an attachment's file never changes under its ID.
	emailAttachmentCache sync.Map
	// photoURLs caches signed profile photo URLs across requests.
	photoURLs signedURLCache
	// photoThumbs lets requests for the same missing thumbnail share one attempt.
	photoThumbs singleflight.Group
	// dbPinger backs the health check's database probe; nil skips the probe.
	dbPinger dbPinger
	// chatClient calls the Gemini model behind /v1/chat.
	chatClient *http.Client
	// notionClient reads the public Notion hackerpack when a super admin
	// refreshes the assistant's copy of it.
	notionClient *http.Client
	// chatLimiter is the per-user hourly question budget for /v1/chat,
	// separate from the request limiters above.
	chatLimiter chatRateLimiter
}

type dbPinger interface {
	PingContext(ctx context.Context) error
}

// demoConfig only applies when ENV=demo.
type demoConfig struct {
	// resetEvery is how old the demo data may get before it is rebuilt.
	resetEvery time.Duration
}

type config struct {
	addr             string
	db               dbConfig
	env              string
	demo             demoConfig
	appURL           string
	frontendURL      string
	mail             mailer.Config
	gcs              gcsConfig
	auth             authConfig
	rateLimiter      ratelimiter.Config
	clientIP         clientIPConfig
	supertokens      supertokensConfig
	publicCORSOrigin string
	vapid            vapidConfig
	dispatcher       dispatcherConfig
	appleWallet      appleWalletConfig
	observability    observabilityConfig
	aiDetectorURL    string
	aiDetectorToken  string
	chat             chatConfig
}

// clientIPConfig selects the trusted source of the client address used for
// per-IP rate limiting. The peer is the TCP address, or the X-Forwarded-For
// entry trustedProxies hops from the right. header replaces the peer only
// when the peer falls inside headerTrustedCIDRs, i.e. the edge that sets it.
type clientIPConfig struct {
	header             string
	headerTrustedCIDRs []netip.Prefix
	trustedProxies     int
}

type vapidConfig struct {
	publicKey  string
	privateKey string
	subject    string
	// allowedEndpointHosts is the push-service host allowlist (exact or
	// subdomain match) that subscription endpoints must fall under.
	allowedEndpointHosts []string
}

// dispatcherConfig tunes the scheduled-notification dispatcher.
type dispatcherConfig struct {
	// maxLateness is how far past its scheduled time a notification may still be
	// delivered. Past it the notification is failed rather than sent, because a
	// "starting in 15 minutes" reminder arriving an hour late misinforms hackers.
	maxLateness time.Duration
}

type supertokensConfig struct {
	appName            string
	connectionURI      string
	apiKey             string
	googleClientID     string
	googleClientSecret string
}

type authConfig struct {
	basic           basicConfig
	publicAPIKey    string
	ctfSharedSecret string
	// scanCodeKey signs person QR codes (SCAN_CODE_SECRET).
	scanCodeKey []byte
}

type basicConfig struct {
	user string
	pass string
}
type gcsConfig struct {
	bucketName string
}

type dbConfig struct {
	addr         string
	maxOpenConns int
	maxIdleConns int
	maxIdleTime  string // TODO: LOOK INTO NOT USING A STRING FOR TIME
}

const swaggerTagsSorter = `(a, b) => {
	const order = [
		"health",
		"auth",
		"public",
		"hackers",
		"admin/applications",
		"admin/reviews",
		"admin/scans",
		"admin/schedule",
		"admin/sponsors",
		"admin/faq",
		"superadmin/applications",
		"superadmin/chat",
		"superadmin/emails",
		"superadmin/hacker-links",
		"superadmin/referrals",
		"superadmin/settings",
		"superadmin/users"
	];
	const index = (tag) => {
		const i = order.indexOf(tag);
		return i === -1 ? 999 : i;
	};
	return index(a) - index(b) || a.localeCompare(b);
}`

func (app *application) mount() http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(app.clientIPMiddleware())
	r.Use(app.requestLoggingMiddleware)

	// CORS
	allowedOrigins := []string{}
	if app.config.frontendURL != app.config.appURL {
		allowedOrigins = append(allowedOrigins, app.config.frontendURL)
	}
	if app.config.publicCORSOrigin != "" {
		allowedOrigins = append(allowedOrigins, app.config.publicCORSOrigin)
	}
	if len(allowedOrigins) > 0 {
		r.Use(cors.Handler(cors.Options{
			AllowedOrigins:   allowedOrigins,
			AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
			AllowedHeaders:   append([]string{"Content-Type", "X-API-Key", auth.ReferralCodeHeader}, supertokens.GetAllCORSHeaders()...),
			AllowCredentials: true,
		}))
	}

	// SuperTokens middleware handles /auth/ routes automatically.
	// Applied at root level so it intercepts /auth/* requests.
	r.Use(supertokens.Middleware)

	r.Route("/v1", func(r chi.Router) {
		// Ratelimiter. Scoped to the API so the SPA shell and static assets
		// (served from /*) are never throttled; /auth/* is handled by the
		// SuperTokens middleware above and never reaches this router.
		if app.config.rateLimiter.Enabled {
			r.Use(app.RateLimiterMiddleware)
		}
		r.Use(app.HackathonMiddleware)

		// Public API (key auth)
		r.Route("/public", func(r chi.Router) {
			// Logo bytes are keyless: the URLs go straight into <img> tags and
			// image optimizers, which cannot send X-API-Key.
			r.Get("/sponsors/{sponsorID}/logo", app.getPublicSponsorLogoHandler)
			r.Get("/email/banner.jpg", app.getEmailBannerHandler)
			r.Get("/email/assets/{assetID}", app.getEmailAssetHandler)

			r.Group(func(r chi.Router) {
				r.Use(app.APIKeyMiddleware)
				r.Get("/schedule", app.getPublicScheduleHandler)
				r.Get("/sponsors", app.getPublicSponsorsHandler)
				r.Get("/faq", app.getPublicFAQHandler)
				r.Get("/tracks", app.getPublicTracksHandler)
			})
		})

		// CTF check-in lookup (ctf.go): server to server, with its own key and
		// response contract. Hackathon specific; remove after Nov 15, 2026.
		r.With(app.CTFAPIKeyMiddleware).Post("/ctf/check-in", app.ctfCheckInHandler)

		// Legal document links. Unauthenticated on purpose: the login page
		// tells hackers they agree to these before they have a session.
		r.Get("/legal", app.getLegalConfigHandler)

		// Tells the portal whether to show the demo banner and logins.
		r.Get("/demo", app.getDemoConfigHandler)
		if app.isDemo() {
			r.Post("/demo/login", app.demoLoginHandler)
		}

		// Referral link visits. Unauthenticated: the visitor has no session
		// yet, and the rate limiter above bounds how far a count can be padded.
		r.Post("/referrals/{code}/visit", app.recordReferralVisitHandler)

		// The page a shared ticket link lands on (share_ticket.go). Public:
		// anyone the hacker shared it with can open it.
		r.Get("/tickets/{applicationID}", app.getSharedTicketHandler)

		// Auth endpoints not handled by SuperTokens
		r.Get("/auth/check-email", app.checkEmailAuthMethodHandler)
		r.With(app.AuthRequiredMiddleware).Get("/auth/me", app.getCurrentUserHandler)
		// Basic auth
		r.With(app.BasicAuthMiddleware).Get("/health", app.healthCheckHandler)
		r.With(app.BasicAuthMiddleware).Get("/debug/vars", expvar.Handler().ServeHTTP)

		// Swagger docs
		r.With(app.BasicAuthMiddleware).Get("/swagger/*", httpSwagger.Handler(
			httpSwagger.URL("doc.json"),
			httpSwagger.UIConfig(map[string]string{
				"tagsSorter": swaggerTagsSorter,
			}),
		))

		r.Group(func(r chi.Router) {
			r.Use(app.AuthRequiredMiddleware)

			// Push notifications (any authenticated user)
			r.Route("/notifications", func(r chi.Router) {
				r.Get("/feed", app.getNotificationFeedHandler)
				r.Post("/seen", app.markNotificationsSeenHandler)
				r.Get("/vapid-public-key", app.getVapidPublicKeyHandler)
				r.Post("/subscribe", app.subscribePushHandler)
				r.Delete("/subscribe", app.unsubscribePushHandler)
			})

			// Hacker Routes
			r.Get("/schedule", app.getHackerScheduleHandler)
			r.Get("/schedule/date-range", app.getHackerScheduleDateRange)
			r.Get("/schedule/tags", app.listScheduleTagsHandler)
			r.Get("/faq", app.getHackerFAQHandler)
			r.Get("/hacker-links", app.getHackerLinksHandler)
			r.Get("/points-config", app.getPointsConfigHandler)
			r.Get("/hackathon-config", app.getHackathonConfigHandler)
			r.Delete("/users/me", app.deleteMyAccountHandler)
			r.Patch("/users/me/theme", app.updateMyThemeHandler)
			r.Get("/users/me/photo", app.getMyPhotoHandler)
			r.Put("/users/me/photo", app.setMyPhotoHandler)
			r.Delete("/users/me/photo", app.deleteMyPhotoHandler)
			r.Post("/users/me/photo-upload-url", app.generateMyPhotoUploadURLHandler)
			// The handler itself insists on the hacker role: admins must not be
			// able to demote themselves into the sponsor portal.
			r.Post("/users/me/sponsor-role", app.switchToSponsorHandler)

			// Attendee directory: confirmed RSVPs, organizers and sponsors
			// connect with each other; organizers also moderate it.
			r.Route("/directory", func(r chi.Router) {
				r.Get("/status", app.getDirectoryStatusHandler)
				r.Group(func(r chi.Router) {
					r.Use(app.DirectoryAccessMiddleware)
					r.Get("/", app.listDirectoryHandler)
					r.Get("/teams", app.listDirectoryTeamsHandler)
					r.Get("/{userID}", app.getDirectoryMemberHandler)
					r.Get("/sponsors/{sponsorID}", app.getDirectoryBoothHandler)
					r.Put("/sponsors/{sponsorID}/share", app.shareDirectoryBoothHandler)
					r.Delete("/sponsors/{sponsorID}/share", app.unshareDirectoryBoothHandler)
					r.Get("/{userID}/photo", app.getDirectoryPhotoHandler)
					r.With(app.RequireRoleMiddleware(store.RoleAdmin)).Put("/{userID}/hidden", app.setDirectoryHiddenHandler)
					r.Get("/me", app.getMyDirectoryProfileHandler)
					r.Put("/me", app.updateMyDirectoryProfileHandler)
					r.Put("/me/hidden", app.setMyDirectoryHiddenHandler)
					r.Post("/me/welcomed", app.markDirectoryWelcomedHandler)
					r.Post("/{userID}/connect", app.connectDirectoryHandler)
					r.Post("/connections/{connectionID}/accept", app.acceptDirectoryConnectionHandler)
					r.Post("/connections/{connectionID}/decline", app.declineDirectoryConnectionHandler)
					r.Delete("/connections/{connectionID}", app.deleteDirectoryConnectionHandler)
				})
			})

			// Hacker-only: sponsors sit outside the role hierarchy, so this
			// keeps them from creating an application or a wallet pass, or
			// spending model calls on the hacker assistant.
			// Hardware lending: browsing follows the directory's RSVP gate,
			// checked in the handlers; photos load for any signed-in user.
			r.Route("/hardware", func(r chi.Router) {
				r.Get("/", app.getHardwarePageHandler)
				r.Post("/requests", app.createHardwareRequestHandler)
				r.Post("/requests/{requestID}/cancel", app.cancelHardwareRequestHandler)
				r.Get("/items/{itemID}/photo", app.getHardwarePhotoHandler)
			})
			// Teams (teams.go): hackers who pass the directory's RSVP rule,
			// checked in the handlers. Hardware, prints and sponsor codes are
			// all filed for the team.
			r.Route("/teams", func(r chi.Router) {
				r.Post("/", app.createTeamHandler)
				r.Get("/me", app.getMyTeamHandler)
				r.Put("/me", app.renameTeamHandler)
				r.Post("/me/leave", app.leaveTeamHandler)
				r.Post("/me/invites", app.inviteToTeamHandler)
				r.Delete("/me/invites/{inviteID}", app.cancelTeamInviteHandler)
				r.Post("/me/photo-upload-url", app.teamPhotoUploadURLHandler)
				r.Put("/me/photo", app.setTeamPhotoHandler)
				r.Delete("/me/photo", app.deleteTeamPhotoHandler)
				r.Post("/invites/{inviteID}/accept", app.acceptTeamInviteHandler)
				r.Post("/invites/{inviteID}/decline", app.declineTeamInviteHandler)
			})
			// Sponsor codes (codes.go): checked-in hackers, checked in the
			// handlers.
			r.Route("/codes", func(r chi.Router) {
				r.Get("/", app.getCodesHandler)
				r.Post("/{sponsorID}/claim", app.claimCodeHandler)
				r.Post("/{sponsorID}/requests", app.requestCodeHandler)
			})
			// 3D prints share the hardware page and its gate.
			r.Route("/prints", func(r chi.Router) {
				r.Get("/", app.getPrintsPageHandler)
				r.Post("/", app.createPrintJobHandler)
				r.Post("/upload-url", app.printUploadURLHandler)
				r.Post("/{jobID}/file", app.replacePrintFileHandler)
				r.Post("/{jobID}/reply", app.replyPrintJobHandler)
				r.Get("/{jobID}/preview", app.getPrintPreviewHandler)
				r.Post("/{jobID}/cancel", app.cancelPrintJobHandler)
			})

			r.Group(func(r chi.Router) {
				r.Use(app.RequireRoleMiddleware(store.RoleHacker))
				r.Get("/wallet/apple-pass/status", app.getAppleWalletStatusHandler)
				r.Get("/wallet/apple-pass", app.getAppleWalletPassHandler)
				r.Get("/chat/status", app.getChatStatusHandler)
				r.Post("/chat", app.chatHandler)
			})

			r.With(app.RequireRoleMiddleware(store.RoleHacker)).Route("/applications", func(r chi.Router) {
				r.Get("/me", app.getOrCreateApplicationHandler)
				r.Get("/enabled", app.getApplicationsEnabled)
				// Viewing your own resume is allowed in any status,
				// even after applications close.
				r.Get("/me/resume-url", app.getMyResumeDownloadURLHandler)
				r.Post("/me/ticket-upload-url", app.generateShareTicketUploadURLHandler)

				// RSVP is gated by its own toggle, not ApplicationsEnabled:
				// applications are typically closed by the time acceptances go out.
				r.Get("/me/rsvp", app.getMyRSVPHandler)
				r.Group(func(r chi.Router) {
					r.Use(app.RSVPEnabledMiddleware)
					r.Post("/me/rsvp", app.submitMyRSVPHandler)
				})
				// Giving a spot back stays open after RSVPs close
				r.Post("/me/rsvp/withdraw", app.withdrawMyRSVPHandler)

				// Travel RSVP (proof of travel) mirrors the RSVP gating with its own toggle
				r.Get("/me/travel-rsvp", app.getMyTravelRSVPHandler)
				r.Get("/me/travel-rsvp/receipt-url", app.getMyTravelReceiptURLHandler)
				r.Group(func(r chi.Router) {
					r.Use(app.TravelRSVPEnabledMiddleware)
					r.Post("/me/travel-rsvp", app.submitMyTravelRSVPHandler)
					r.Post("/me/travel-rsvp/receipt-upload-url", app.generateTravelReceiptUploadURLHandler)
				})

				r.Group(func(r chi.Router) {
					r.Use(app.ApplicationsEnabledMiddleware)
					r.Patch("/me", app.updateApplicationHandler)
					r.Post("/me/submit", app.submitApplicationHandler)
					r.Post("/me/resume-upload-url", app.generateResumeUploadURLHandler)
					r.Delete("/me/resume", app.deleteResumeHandler)
				})
			})

			// Sponsor portal: consented applicants only, read-only.
			r.Route("/sponsor", func(r chi.Router) {
				r.Use(app.RequireSponsorMiddleware)
				r.Get("/config", app.getSponsorConfigHandler)
				r.Get("/team", app.listSponsorTeamHandler)
				r.Get("/applicants", app.listSponsorApplicantsHandler)
				r.Get("/applicants/stats", app.getSponsorApplicantStatsHandler)
				r.Get("/applicants/export.csv", app.exportSponsorApplicantsCSVHandler)
				r.Get("/applicants/resumes.zip", app.downloadSponsorResumesZipHandler)
				r.Get("/applicants/{applicationID}", app.getSponsorApplicantHandler)
				r.Get("/applicants/{applicationID}/resume-url", app.getSponsorApplicantResumeURLHandler)
				r.Get("/applicants/{applicationID}/notes", app.listSponsorNotesHandler)
				r.Put("/applicants/{applicationID}/notes", app.saveSponsorNoteHandler)
				r.Put("/applicants/{applicationID}/star", app.setSponsorStarHandler)
				r.Put("/applicants/{applicationID}/viewed", app.setSponsorViewedHandler)
			})

			r.Group(func(r chi.Router) {
				r.Use(app.RequireRoleMiddleware(store.RoleAdmin))
				// Admin routes
				r.Route("/admin", func(r chi.Router) {

					r.Get("/settings/priority-deadline", app.getPriorityDeadline)

					// Applications
					r.Route("/applications", func(r chi.Router) {
						r.Get("/", app.listApplicationsHandler)
						r.Get("/stats", app.getApplicationStatsHandler)
						r.Get("/stats/timeline", app.getApplicationTimelineHandler)
						r.Get("/stats/event-timeline", app.getEventTimelineHandler)
						r.Get("/{applicationID}", app.getApplication)
						r.Get("/{applicationID}/resume-url", app.getResumeDownloadURLHandler)
						r.Get("/{applicationID}/travel-receipt-urls", app.getTravelReceiptURLsHandler)

						// Assigned Applications
						r.Get("/{applicationID}/notes", app.getApplicationNotes)
						r.Patch("/{applicationID}/ai-assessment", app.updateAIAssessment)
						r.Post("/{applicationID}/ai-assessment/calculate", app.calculateAIPercent)
					})

					// Reviews
					r.Route("/reviews", func(r chi.Router) {
						r.Get("/pending", app.getPendingReviews)
						r.Post("/claim", app.claimReviews)
						r.Put("/{reviewID}", app.submitVote)
						r.Get("/completed", app.getCompletedReviews)
						r.Get("/leaderboard", app.getReviewLeaderboard)
					})

					// Scans
					r.Route("/scans", func(r chi.Router) {
						r.Post("/", app.createScanHandler)
						r.Get("/types", app.getScanTypesHandler)
						r.Get("/user/{userID}", app.getUserScansHandler)
						r.Get("/stats", app.getScanStatsHandler)
						r.Post("/rebalance-stats", app.rebalanceScanStatsHandler)
					})

					// Schedule
					r.Route("/schedule", func(r chi.Router) {
						r.Get("/", app.listScheduleHandler)
						r.Get("/date-range", app.getAdminScheduleDateRange)
						r.Get("/edit-permission", app.getScheduleEditPermissionHandler)

						r.Group(func(r chi.Router) {
							r.Use(app.AdminScheduleEditPermissionMiddleware)
							r.Post("/", app.createScheduleHandler)
							r.Put("/{scheduleID}", app.updateScheduleHandler)
							r.Delete("/{scheduleID}", app.deleteScheduleHandler)
							r.Post("/tags", app.createScheduleTagHandler)
							r.Put("/tags/{tagID}", app.updateScheduleTagHandler)
							r.Delete("/tags/{tagID}", app.deleteScheduleTagHandler)
						})
					})

					// Sponsors
					r.Route("/sponsors", func(r chi.Router) {
						r.Get("/", app.listSponsorsHandler)
						r.Get("/edit-permission", app.getSponsorEditPermissionHandler)
						r.Get("/tier-order", app.getSponsorTierOrderHandler)

						r.Group(func(r chi.Router) {
							r.Use(app.AdminSponsorEditPermissionMiddleware)
							r.Put("/tier-order", app.updateSponsorTierOrderHandler)
							r.Post("/tier-order/rename", app.renameSponsorTierHandler)
							r.Post("/", app.createSponsorHandler)
							r.Put("/{sponsorID}", app.updateSponsorHandler)
							r.Delete("/{sponsorID}", app.deleteSponsorHandler)
							r.Put("/{sponsorID}/logo", app.uploadLogoHandler)
						})
					})

					// FAQ
					r.Route("/faq", func(r chi.Router) {
						r.Get("/", app.listFAQsHandler)
						r.Get("/edit-permission", app.getFAQEditPermissionHandler)

						r.Group(func(r chi.Router) {
							r.Use(app.AdminFAQEditPermissionMiddleware)
							r.Post("/", app.createFAQHandler)
							r.Put("/{faqID}", app.updateFAQHandler)
							r.Delete("/{faqID}", app.deleteFAQHandler)
						})
					})

					r.Route("/hardware", func(r chi.Router) {
						r.Get("/items", app.listHardwareItemsAdminHandler)
						r.Post("/items", app.createHardwareItemHandler)
						r.Put("/items/{itemID}", app.updateHardwareItemHandler)
						r.Delete("/items/{itemID}", app.deleteHardwareItemHandler)
						r.Put("/items/{itemID}/photo", app.uploadHardwarePhotoHandler)
						r.Delete("/items/{itemID}/photo", app.deleteHardwarePhotoHandler)
						r.Get("/requests", app.listHardwareRequestsHandler)
						r.Post("/requests/{requestID}/approve", app.approveHardwareRequestHandler)
						r.Post("/requests/{requestID}/reject", app.rejectHardwareRequestHandler)
						r.Post("/requests/{requestID}/checkout", app.checkoutHardwareRequestHandler)
						r.Post("/requests/{requestID}/return", app.returnHardwareRequestHandler)
					})
					r.Route("/prints", func(r chi.Router) {
						r.Get("/", app.listPrintJobsHandler)
						r.Get("/{jobID}/file", app.downloadPrintFileHandler)
						r.Post("/{jobID}/{action}", app.printActionHandler)
					})
					r.Get("/teams", app.listTeamsHandler)
					r.Route("/code-requests", func(r chi.Router) {
						r.Get("/", app.listCodeRequestsHandler)
						r.Post("/{requestID}/{action}", app.decideCodeRequestHandler)
					})
					r.Route("/printers", func(r chi.Router) {
						r.Get("/", app.listPrintersHandler)
						r.Post("/", app.createPrinterHandler)
						r.Put("/{printerID}", app.updatePrinterHandler)
						r.Delete("/{printerID}", app.deletePrinterHandler)
					})
				})
			})

			r.Group(func(r chi.Router) {
				r.Use(app.RequireRoleMiddleware(store.RoleSuperAdmin))
				// Super admin routes
				r.Route("/superadmin", func(r chi.Router) {
					r.Get("/hackathons", app.listHackathonsHandler)
					r.Post("/reset-hackathon", app.resetHackathonHandler)
					r.Post("/admit", app.admitHackerHandler)
					r.Get("/forms/summary", app.getFormsOverview)

					// Hacker links
					r.Route("/hacker-links", func(r chi.Router) {
						r.Get("/", app.listHackerLinksHandler)
						r.Post("/", app.createHackerLinkHandler)
						r.Put("/{linkID}", app.updateHackerLinkHandler)
						r.Delete("/{linkID}", app.deleteHackerLinkHandler)
					})

					// Judging tables from the jury's CSV
					r.Get("/jury", app.getJuryHandler)
					r.Post("/jury/import", app.importJuryHandler)

					// Hacker chat assistant: its budget and the facts it answers from
					r.Route("/chat", func(r chi.Router) {
						r.Get("/settings", app.getChatSettingsHandler)
						r.Put("/settings", app.updateChatSettingsHandler)
						r.Get("/facts", app.listChatFactsHandler)
						r.Post("/facts", app.createChatFactHandler)
						r.Put("/facts/{factID}", app.updateChatFactHandler)
						r.Delete("/facts/{factID}", app.deleteChatFactHandler)
						r.Get("/starters", app.listChatStartersHandler)
						r.Post("/starters", app.createChatStarterHandler)
						r.Put("/starters/{starterID}", app.updateChatStarterHandler)
						r.Delete("/starters/{starterID}", app.deleteChatStarterHandler)
						r.Get("/hackerpack", app.getChatHackerpackHandler)
						r.Put("/hackerpack", app.updateChatHackerpackURLHandler)
						r.Post("/hackerpack/refresh", app.refreshChatHackerpackHandler)
						r.Get("/blocks", app.listChatBlocksHandler)
						r.Delete("/blocks/{userID}", app.deleteChatBlockHandler)
					})

					// Configs
					r.Route("/settings", func(r chi.Router) {
						r.Get("/schema-contract", app.getSchemaContract)
						r.Get("/application-schema", app.getApplicationSchema)
						r.Put("/application-schema", app.updateApplicationSchema)
						r.Get("/rsvp-schema", app.getRSVPSchema)
						r.Put("/rsvp-schema", app.updateRSVPSchema)
						r.Get("/rsvp-enabled", app.getRSVPEnabled)
						r.Put("/rsvp-enabled", app.setRSVPEnabled)
						r.Get("/travel-applications-enabled", app.getTravelApplicationsEnabled)
						r.Put("/travel-applications-enabled", app.setTravelApplicationsEnabled)
						r.Get("/check-in-requires-rsvp", app.getCheckInRequiresRSVP)
						r.Put("/check-in-requires-rsvp", app.setCheckInRequiresRSVP)
						r.Get("/travel-rsvp-schema", app.getTravelRSVPSchema)
						r.Put("/travel-rsvp-schema", app.updateTravelRSVPSchema)
						r.Get("/hardware-request-schema", app.getHardwareRequestSchema)
						r.Put("/hardware-request-schema", app.updateHardwareRequestSchema)
						r.Get("/hardware-requests-enabled", app.getHardwareRequestsEnabled)
						r.Put("/hardware-requests-enabled", app.setHardwareRequestsEnabled)
						r.Get("/print-request-schema", app.getPrintRequestSchema)
						r.Put("/print-request-schema", app.updatePrintRequestSchema)
						r.Get("/print-requests-enabled", app.getPrintRequestsEnabled)
						r.Put("/print-requests-enabled", app.setPrintRequestsEnabled)
						r.Get("/codes-enabled", app.getCodesEnabled)
						r.Put("/codes-enabled", app.setCodesEnabled)
						r.Get("/print-bed-size", app.getPrintBedSize)
						r.Put("/print-bed-size", app.setPrintBedSize)
						r.Get("/travel-rsvp-enabled", app.getTravelRSVPEnabled)
						r.Put("/travel-rsvp-enabled", app.setTravelRSVPEnabled)
						r.Get("/reviews-per-app", app.getReviewsPerApp)
						r.Post("/reviews-per-app", app.setReviewsPerApp)
						r.Put("/review-assignment-toggle", app.setReviewAssignmentToggle)
						r.Get("/admin-schedule-edit-toggle", app.getAdminScheduleEditToggle)
						r.Post("/admin-schedule-edit-toggle", app.setAdminScheduleEditToggle)
						r.Get("/admin-sponsor-edit-toggle", app.getAdminSponsorEditToggle)
						r.Post("/admin-sponsor-edit-toggle", app.setAdminSponsorEditToggle)
						r.Get("/admin-faq-edit-toggle", app.getAdminFAQEditToggle)
						r.Post("/admin-faq-edit-toggle", app.setAdminFAQEditToggle)
						r.Get("/hackathon-date-range", app.getHackathonDateRange)
						r.Post("/hackathon-date-range", app.setHackathonDateRange)
						r.Post("/points-name", app.setPointsName)
						r.Get("/points-enabled", app.getPointsEnabled)
						r.Post("/points-enabled", app.setPointsEnabled)
						r.Get("/hackathon-name", app.getHackathonName)
						r.Post("/hackathon-name", app.setHackathonName)
						r.Get("/contact-email", app.getContactEmail)
						r.Post("/contact-email", app.setContactEmail)
						r.Get("/from-email", app.getFromEmail)
						r.Post("/from-email", app.setFromEmail)
						r.Get("/from-name", app.getFromName)
						r.Post("/from-name", app.setFromName)
						r.Get("/application-due-date", app.getApplicationDueDate)
						r.Post("/application-due-date", app.setApplicationDueDate)
						r.Get("/priority-deadline", app.getPriorityDeadlineStats)
						r.Put("/priority-deadline", app.setPriorityDeadline)
						r.Get("/privacy-policy-url", app.getPrivacyPolicyURL)
						r.Post("/privacy-policy-url", app.setPrivacyPolicyURL)
						r.Get("/terms-url", app.getTermsURL)
						r.Post("/terms-url", app.setTermsURL)
						r.Get("/onboarding-status", app.getOnboardingStatus)
						r.Put("/scan-types", app.updateScanTypesHandler)
						r.Get("/meal-groups", app.getMealGroups)
						r.Put("/meal-groups", app.updateMealGroups)
						r.Get("/meal-groups/stats", app.getMealGroupStats)
						r.Put("/applications-enabled", app.setApplicationsEnabled)
						r.Get("/sponsor-portal", app.getSponsorPortalSettingsHandler)
						r.Put("/sponsor-portal", app.setSponsorPortalSettingsHandler)
					})

					// Sponsor code pools; only super admins see or load codes.
					r.Route("/code-pools", func(r chi.Router) {
						r.Get("/", app.listCodePoolsHandler)
						r.Post("/", app.createCodePoolHandler)
						r.Put("/{sponsorID}", app.updateCodePoolHandler)
						r.Delete("/{sponsorID}", app.deleteCodePoolHandler)
						r.Get("/{sponsorID}/schema", app.getCodePoolSchemaHandler)
						r.Put("/{sponsorID}/schema", app.updateCodePoolSchemaHandler)
						r.Post("/{sponsorID}/codes", app.importCodesHandler)
					})

					// Who may sign in as a sponsor
					r.Route("/sponsor-access", func(r chi.Router) {
						r.Get("/", app.listSponsorAccessHandler)
						r.Post("/", app.createSponsorAccessHandler)
						r.Put("/{accessID}", app.updateSponsorAccessHandler)
						r.Delete("/{accessID}", app.deleteSponsorAccessHandler)
					})

					r.Route("/walk-ins", func(r chi.Router) {
						r.Get("/", app.getWalkInsHandler)
						r.Post("/promote", app.promoteWalkInsHandler)
					})

					r.Route("/applications", func(r chi.Router) {
						r.Post("/assign", app.batchAssignReviews)
						r.Patch("/{applicationID}/status", app.setApplicationStatus)
						r.Patch("/{applicationID}/travel-status", app.setApplicationTravelStatus)
						// Full edit access to any hacker's application
						r.Patch("/{applicationID}", app.adminUpdateApplicationHandler)
						r.Post("/{applicationID}/resume-upload-url", app.adminResumeUploadURLHandler)
						r.Delete("/{applicationID}/resume", app.adminDeleteResumeHandler)
						// Repair hatches for the one-shot hacker RSVPs
						r.Post("/rsvp/forfeit", app.forfeitRSVPsHandler)
						r.Post("/{applicationID}/rsvp/reset", app.resetApplicationRSVPHandler)
						r.Patch("/{applicationID}/rsvp-status", app.setApplicationRSVPStatusHandler)
						r.Post("/{applicationID}/release", app.releaseApplicationDecisionHandler)
						r.Post("/{applicationID}/check-in", app.checkInApplicationHandler)
						r.Delete("/{applicationID}/check-in", app.undoCheckInHandler)
						r.Post("/{applicationID}/travel-rsvp/reset", app.resetApplicationTravelRSVPHandler)
					})

					// Outbound emails and their templates
					r.Route("/emails", func(r chi.Router) {
						r.Get("/decisions/stats", app.getDecisionEmailStatsHandler)
						r.Post("/decisions", app.sendDecisionEmailsHandler)
						r.Post("/preview", app.previewEmailHandler)
						r.Post("/audience", app.emailAudienceHandler)
						r.Get("/audience/export.csv", app.exportEmailAudienceHandler)
						r.Get("/sends", app.listEmailSendsHandler)
						r.Post("/sends", app.sendEmailHandler)
						r.Get("/sends/{sendID}/failures", app.listEmailSendFailuresHandler)
						r.Post("/test", app.sendTestEmailHandler)
						r.Post("/images/upload-url", app.emailImageUploadURLHandler)
						r.Post("/attachments/upload-url", app.emailAttachmentUploadURLHandler)
						r.Route("/templates", func(r chi.Router) {
							r.Get("/", app.listEmailTemplatesHandler)
							r.Post("/", app.createEmailTemplateHandler)
							r.Get("/{key}", app.getEmailTemplateHandler)
							r.Put("/{key}", app.saveEmailTemplateHandler)
							r.Delete("/{key}", app.deleteEmailTemplateHandler)
							r.Get("/{key}/versions", app.listEmailTemplateVersionsHandler)
						})
					})

					r.Route("/decisions/releases", func(r chi.Router) {
						r.Get("/", app.listDecisionReleasesHandler)
						r.Get("/preview", app.previewDecisionReleaseHandler)
						r.Post("/", app.createDecisionReleaseHandler)
						r.Post("/{releaseID}/undo", app.undoDecisionReleaseHandler)
					})

					// User Management
					r.Route("/users", func(r chi.Router) {
						r.Get("/", app.searchUsersHandler)
						r.Patch("/{userID}/role", app.updateUserRoleHandler)
						r.Delete("/{userID}", app.deleteUserHandler)
					})

					// Referrals
					r.Route("/referrals", func(r chi.Router) {
						r.Get("/", app.listReferralsHandler)
						r.Post("/", app.createReferralHandler)
						r.Put("/{referralID}", app.updateReferralHandler)
						r.Delete("/{referralID}", app.deleteReferralHandler)
						r.Get("/{referralID}/signups", app.listReferralSignupsHandler)
					})

					// Scheduled push notifications
					r.Route("/notifications", func(r chi.Router) {
						r.Get("/", app.listScheduledNotificationsHandler)
						r.Post("/", app.createScheduledNotificationHandler)
						r.Post("/from-schedule", app.generateScheduleNotificationsHandler)
						r.Post("/delay", app.delayScheduledNotificationsHandler)
						r.Patch("/{notificationID}", app.updateScheduledNotificationHandler)
						r.Delete("/{notificationID}", app.deleteScheduledNotificationHandler)
					})
				})
			})
		})
	})

	// Public ticket share links (share_ticket.go). Unauthenticated and outside
	// /v1, so they get the limiter here.
	r.Group(func(r chi.Router) {
		if app.config.rateLimiter.Enabled {
			r.Use(app.RateLimiterMiddleware)
		}
		r.Get("/t/{applicationID}", app.shareTicketPageHandler)
		r.Get("/t/{applicationID}/ticket.jpg", app.shareTicketImageHandler)
	})

	// frontend static files
	r.Handle("/*", app.spaHandler("./static"))

	return r
}

func (app *application) run(mux http.Handler) error {

	server := &http.Server{
		Addr:         app.config.addr,
		Handler:      mux,
		WriteTimeout: time.Second * 30,
		ReadTimeout:  time.Second * 10,
		IdleTimeout:  time.Minute,
	}

	// Graceful shutdown
	shutdown := make(chan error)

	go func() {
		quit := make(chan os.Signal, 1)

		signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
		s := <-quit

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		app.logger.Infow("server caught", "signal", s.String())

		if app.dispatcherCancel != nil {
			app.dispatcherCancel()
		}

		err := server.Shutdown(ctx)
		app.drainBackgroundJobs(ctx)
		shutdown <- err
	}()

	app.logger.Infow("server has started", "addr", app.config.addr, "env", app.config.env)

	err := server.ListenAndServe()
	if !errors.Is(err, http.ErrServerClosed) {
		return err
	}

	err = <-shutdown
	if err != nil {
		return err
	}

	app.logger.Infow("server has stopped", "addr", app.config.addr, "env", app.config.env)

	return nil
}

// drainBackgroundJobs waits for request-spawned goroutines to finish, giving
// up when ctx expires so shutdown stays bounded.
func (app *application) drainBackgroundJobs(ctx context.Context) {
	done := make(chan struct{})
	go func() {
		app.backgroundJobs.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-ctx.Done():
		app.logger.Warnw("shutdown timed out waiting for background jobs", "error", ctx.Err())
	}
}
