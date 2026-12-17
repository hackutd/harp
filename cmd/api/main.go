package main

import (
	"context"
	"errors"
	"expvar"
	"net/http"
	"os"
	"runtime"
	"strings"
	"time"

	_ "github.com/hackutd/harp/docs"
	"github.com/hackutd/harp/internal/auth"
	"github.com/hackutd/harp/internal/db"
	"github.com/hackutd/harp/internal/env"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/logger"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/ratelimiter"
	"github.com/hackutd/harp/internal/store"
	"github.com/joho/godotenv"
)

var version = "dev"

// @title						Harp API
// @version					1.0
// @description				API for HARP, the Hackathon Administration & Resources Platform
// @contact.name				Harp maintainers
// @contact.url				https://github.com/hackutd/harp/issues
// @license.name				MIT
// @license.url				https://github.com/hackutd/harp/blob/main/LICENSE
// @BasePath					/v1
// @securityDefinitions.apikey	CookieAuth
// @in							cookie
// @name						sAccessToken
func main() {

	// Load env. A missing .env is normal in production, where configuration
	// arrives through the environment; anything else is worth surfacing.
	dotenvErr := godotenv.Load(".env")
	if dotenvErr != nil && errors.Is(dotenvErr, os.ErrNotExist) {
		dotenvErr = nil
	}

	// Init configs
	appURL := env.GetString("APP_URL", "http://localhost:8080")
	frontendURL := env.GetString("FRONTEND_URL", appURL)

	// Wallet passes carry the organizer's name, so fall back through
	// HACKATHON_NAME rather than making every deployment set a second variable
	// with the same answer. These cannot default to "": applewallet.New rejects
	// an empty organization name or description, which would turn
	// APPLE_WALLET_ENABLED=true into a boot failure.
	clientIPHeaderTrustedCIDRs, clientIPCIDRsErr := parseCIDRList(
		env.GetString("CLIENT_IP_HEADER_TRUSTED_CIDRS", cloudflareIPRanges))

	walletOrganizationName := env.GetString("APPLE_WALLET_ORGANIZATION_NAME",
		env.GetString("HACKATHON_NAME", mailer.DefaultHackathonName))

	cfg := config{
		addr:   env.GetString("ADDR", ":8080"),
		appURL: appURL,
		db: dbConfig{
			addr:         env.GetString("DB_ADDR", "postgres://admin:adminpassword@localhost:5432/portal?sslmode=disable"),
			maxOpenConns: env.GetInt("DB_MAX_OPEN_CONNS", 30),
			maxIdleConns: env.GetInt("DB_MAX_IDLE_CONNS", 30),
			maxIdleTime:  env.GetString("DB_MAX_IDLE_TIME", "15m"),
		},
		env: env.GetString("ENV", "development"),
		demo: demoConfig{
			resetEvery: time.Duration(env.GetInt("DEMO_RESET_HOURS", 24)) * time.Hour,
		},
		mail: mailer.Config{
			SendGrid: mailer.SendGridConfig{
				APIKey:             env.GetString("SENDGRID_API_KEY", ""),
				UnsubscribeGroupID: env.GetInt("SENDGRID_UNSUBSCRIBE_GROUP_ID", 0),
			},
			SMTP: mailer.SMTPConfig{
				Host:     env.GetString("EMAIL_HOST", ""),
				Port:     env.GetInt("EMAIL_PORT", 587),
				Username: env.GetString("EMAIL_USERNAME", ""),
				Password: env.GetString("EMAIL_PASSWORD", ""),
			},
			FromEmail:     env.GetString("EMAIL_FROM", "noreply@example.com"),
			FromName:      env.GetString("EMAIL_FROM_NAME", env.GetString("HACKATHON_NAME", mailer.DefaultHackathonName)),
			HackathonName: env.GetString("HACKATHON_NAME", mailer.DefaultHackathonName),
			PortalURL:     frontendURL,
		},
		gcs: gcsConfig{
			bucketName: env.GetString("GCS_BUCKET_NAME", ""),
		},
		auth: authConfig{
			basic: basicConfig{
				user: env.GetRequiredString("AUTH_BASIC_USER"),
				pass: env.GetRequiredString("AUTH_BASIC_PASS"),
			},
			publicAPIKey:    env.GetString("PUBLIC_API_KEY", ""),
			ctfSharedSecret: env.GetString("HARP_SHARED_SECRET", ""),
			scanCodeKey:     []byte(env.GetString("SCAN_CODE_SECRET", "")),
		},
		rateLimiter: ratelimiter.Config{
			// Limit 20 requests every 5 seconds per signed-in user. Requests
			// without a verified session fall back to a per-IP bucket with a
			// larger budget, since a whole venue can sit behind one NAT.
			RequestPerTimeFrame:   env.GetInt("RATELIMITER_REQUESTS_COUNT", 20),
			IPRequestPerTimeFrame: env.GetInt("RATELIMITER_IP_REQUESTS_COUNT", 200),
			TimeFrame:             time.Second * 5,
			Enabled:               env.GetBool("RATE_LIMITER_ENABLED", true),
		},
		clientIP: clientIPConfig{
			header:             env.GetString("CLIENT_IP_HEADER", "CF-Connecting-IP"),
			headerTrustedCIDRs: clientIPHeaderTrustedCIDRs,
			trustedProxies:     env.GetInt("CLIENT_IP_TRUSTED_PROXIES", defaultTrustedProxies()),
		},
		frontendURL:      frontendURL,
		publicCORSOrigin: env.GetString("PUBLIC_CORS_ORIGIN", ""),
		supertokens: supertokensConfig{
			appName:            env.GetString("APP_NAME", "Harp Portal"),
			connectionURI:      env.GetRequiredString("SUPERTOKENS_CONNECTION_URI"),
			apiKey:             env.GetRequiredString("SUPERTOKENS_API_KEY"),
			googleClientID:     env.GetString("GOOGLE_CLIENT_ID", ""),
			googleClientSecret: env.GetString("GOOGLE_CLIENT_SECRET", ""),
		},
		dispatcher: dispatcherConfig{
			maxLateness: time.Duration(env.GetInt("DISPATCHER_MAX_LATENESS_MINUTES", 30)) * time.Minute,
		},
		vapid: vapidConfig{
			publicKey:            env.GetString("VAPID_PUBLIC_KEY", ""),
			privateKey:           env.GetString("VAPID_PRIVATE_KEY", ""),
			subject:              env.GetString("VAPID_SUBJECT", "noreply@example.com"),
			allowedEndpointHosts: parsePushEndpointHosts(env.GetString("PUSH_ENDPOINT_ALLOWED_HOSTS", "")),
		},
		appleWallet: appleWalletConfig{
			enabled:               env.GetBool("APPLE_WALLET_ENABLED", false),
			passTypeIdentifier:    env.GetString("APPLE_WALLET_PASS_TYPE_IDENTIFIER", ""),
			teamIdentifier:        env.GetString("APPLE_WALLET_TEAM_IDENTIFIER", ""),
			organizationName:      walletOrganizationName,
			description:           env.GetString("APPLE_WALLET_DESCRIPTION", walletOrganizationName+" Hacker Pass"),
			certificateBase64:     env.GetString("APPLE_WALLET_CERTIFICATE_BASE64", ""),
			privateKeyBase64:      env.GetString("APPLE_WALLET_PRIVATE_KEY_BASE64", ""),
			wwdrCertificateBase64: env.GetString("APPLE_WALLET_WWDR_CERTIFICATE_BASE64", ""),
			iconPath:              env.GetString("APPLE_WALLET_ICON_PATH", "client/web/public/pwa-192x192.png"),
		},
		observability: observabilityConfig{
			projectID: env.GetString("GOOGLE_CLOUD_PROJECT", ""),
			service:   resolveServiceName(env.GetString("SERVICE_NAME", "harp")),
			version:   version,
		},
		aiDetectorURL:   env.GetString("AI_DETECTOR_URL", ""),
		aiDetectorToken: env.GetString("AI_DETECTOR_TOKEN", ""),
		chat: chatConfig{
			baseURL:       geminiAPIBaseURL,
			apiKey:        env.GetString("GEMINI_API_KEY", ""),
			model:         strings.TrimSpace(env.GetString("CHAT_MODEL", "")),
			thinkingLevel: strings.ToLower(strings.TrimSpace(env.GetString("CHAT_THINKING_LEVEL", ""))),
		},
	}

	// Init Logger
	logger := logger.New(cfg.env)
	defer logger.Sync()

	if dotenvErr != nil {
		logger.Warnw("failed to load .env", "error", dotenvErr)
	}

	if clientIPCIDRsErr != nil {
		logger.Fatalw("invalid CLIENT_IP_HEADER_TRUSTED_CIDRS", "error", clientIPCIDRsErr)
	}

	// A revision that fails to boot never takes traffic, so a deploy that
	// forgot the secret leaves the old one serving instead of signing codes
	// with a known key.
	if len(cfg.auth.scanCodeKey) == 0 {
		if cfg.env != "development" {
			logger.Fatal("SCAN_CODE_SECRET is required: it signs the QR codes staff scan")
		}
		cfg.auth.scanCodeKey = []byte(devScanCodeSecret)
		logger.Warn("SCAN_CODE_SECRET is unset; signing QR codes with the development key")
	}

	chatLocation, err := time.LoadLocation(env.GetString("CHAT_TIMEZONE", "UTC"))
	if err != nil {
		logger.Fatalw("invalid CHAT_TIMEZONE", "error", err)
	}
	cfg.chat.location = chatLocation
	switch cfg.chat.thinkingLevel {
	case "", "minimal", "low", "medium", "high":
	default:
		logger.Fatalw("CHAT_THINKING_LEVEL must be minimal, low, medium, high or empty", "value", cfg.chat.thinkingLevel)
	}

	cfg.observability.projectID = resolveGCPProjectID(context.Background(), cfg.observability.projectID)
	logger.Infow("starting",
		"version", version,
		"env", cfg.env,
		"service", cfg.observability.service,
		"gcp_project", cfg.observability.projectID,
		"go_version", runtime.Version(),
	)

	// Init Database
	conn, err := db.New(
		cfg.db.addr,
		cfg.db.maxOpenConns,
		cfg.db.maxIdleConns,
		cfg.db.maxIdleTime,
	)
	if err != nil {
		logger.Fatalw("failed to connect to database", "error", err)
	}

	defer conn.Close()

	logger.Info("db connection established")

	// A release that went out before its migrations would fail every request
	// that needs them. Refusing to start fails the deploy instead, and Cloud Run
	// keeps the previous revision serving. The demo migrates itself.
	if cfg.env != envDemo {
		behind, err := db.SchemaBehind(context.Background(), conn)
		if err != nil {
			logger.Fatalw("failed to check database migrations", "error", err)
		}
		if behind {
			logger.Fatal("database is behind this build's migrations: apply them (task migrate-up), then deploy again")
		}
	}

	store := store.NewStorage(conn)

	// The demo delivers nothing, so it needs no provider; the placeholder key
	// only gives the email previews something to render through.
	if cfg.env == envDemo && cfg.mail.SMTP.Host == "" && cfg.mail.SendGrid.APIKey == "" {
		cfg.mail.SendGrid.APIKey = "demo-no-delivery"
	}

	// Init mailer — picks provider from .env SMTP or SendGrid, at least one is required
	mailClient, err := mailer.New(cfg.mail)
	if err != nil {
		logger.Fatalw("failed to initialize mailer", "error", err)
	}

	// Staging holds a copy of prod's users, so only organizers get its
	// notification emails. Sign-in links still go out.
	if cfg.env == "staging" {
		mailClient = mailer.WithRecipientGuard(mailClient, organizersOnly(store))
		logger.Info("staging mailer only sends notifications to admins and super admins")
	}

	if cfg.env == envDemo {
		mailClient = mailer.WithoutDelivery(mailClient)
		logger.Info("demo mailer delivers nothing")
	}

	// Settings configured through the SuperAdmin onboarding form win over the
	// env defaults above, so renaming the event never needs a redeploy.
	mailClient.SetIdentityResolver(func() mailer.Identity {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		name, err := store.Settings.GetHackathonName(ctx)
		if err != nil {
			logger.Warnw("failed to read hackathon name setting", "error", err)
		}
		fromEmail, err := store.Settings.GetFromEmail(ctx)
		if err != nil {
			logger.Warnw("failed to read from email setting", "error", err)
		}
		fromName, err := store.Settings.GetFromName(ctx)
		if err != nil {
			logger.Warnw("failed to read from name setting", "error", err)
		}
		contactEmail, err := store.Settings.GetContactEmail(ctx)
		if err != nil {
			logger.Warnw("failed to read contact email setting", "error", err)
		}

		return mailer.Identity{HackathonName: name, FromEmail: fromEmail, FromName: fromName, ReplyTo: contactEmail}
	})

	// Initialize SuperTokens after the mailer so passwordless sign-in uses the
	// themed application email rather than SuperTokens' stock delivery service.
	authCfg := auth.Config{
		Logger:             logger,
		AppName:            cfg.supertokens.appName,
		ConnectionURI:      cfg.supertokens.connectionURI,
		APIKey:             cfg.supertokens.apiKey,
		APIBasePath:        "/auth",
		APIURL:             cfg.appURL,
		FrontendURL:        cfg.frontendURL,
		GoogleClientID:     cfg.supertokens.googleClientID,
		GoogleClientSecret: cfg.supertokens.googleClientSecret,
	}
	if err := auth.InitSuperTokens(authCfg, store, mailClient); err != nil {
		logger.Fatalw("failed to initialize supertokens", "error", err)
	}
	logger.Info("supertokens initialized")

	// Init GCS (optional in local/dev)
	var gcsClient gcs.Client
	if cfg.gcs.bucketName != "" {
		gc, err := gcs.New(context.Background(), cfg.gcs.bucketName)
		if err != nil {
			logger.Fatalw("failed to initialize gcs client", "error", err)
		}
		defer gc.Close()

		gcsClient = gc
		logger.Infow("gcs client initialized", "bucket", cfg.gcs.bucketName)
	}

	// Init rate limiters
	rateLimiter := ratelimiter.NewFixedWindowLimiter(
		cfg.rateLimiter.RequestPerTimeFrame,
		cfg.rateLimiter.TimeFrame,
	)
	ipRateLimiter := ratelimiter.NewFixedWindowLimiter(
		cfg.rateLimiter.IPRequestPerTimeFrame,
		cfg.rateLimiter.TimeFrame,
	)
	photoRateLimiter := ratelimiter.NewFixedWindowLimiter(
		cfg.rateLimiter.RequestPerTimeFrame*6,
		cfg.rateLimiter.TimeFrame,
	)
	// The chat question budget is always on, even when RATE_LIMITER_ENABLED
	// is off: every answer is a paid model call. Its per-hour limit is a
	// super admin setting passed on every Reserve, so none is set here.
	chatLimiter := ratelimiter.NewFixedWindowLimiter(0, chatRateLimitWindow)

	// Apple Wallet signing is optional. If explicitly enabled, invalid or
	// incomplete signing material is a deployment error.
	appleWalletPasses, err := newAppleWalletPassGenerator(cfg.appleWallet)
	if err != nil {
		logger.Fatalw("failed to initialize apple wallet pass generator", "error", err)
	}
	if appleWalletPasses != nil {
		logger.Info("Apple Wallet pass generation enabled")
	}

	// Init app
	app := &application{
		config:            cfg,
		store:             store,
		logger:            logger,
		mailer:            mailClient,
		gcsClient:         gcsClient,
		appleWalletPasses: appleWalletPasses,
		rateLimiter:       rateLimiter,
		ipRateLimiter:     ipRateLimiter,
		photoRateLimiter:  photoRateLimiter,
		inviteNotices:     ratelimiter.NewFixedWindowLimiter(1, time.Hour),
		sessionUserID:     supertokensSessionUserID,
		startDemoSession:  createDemoSession,
		dbPinger:          conn,
		chatClient:        &http.Client{Timeout: chatUpstreamTimeout},
		notionClient:      &http.Client{Timeout: chatNotionRequestTimeout},
		chatLimiter:       chatLimiter,
	}

	// Emails edited on the super admin Emails page replace the built-ins.
	mailClient.SetTemplateResolver(app.savedEmailTemplate)

	// Metrics collected
	expvar.NewString("version").Set(version)
	expvar.Publish("database", expvar.Func(func() any {
		return conn.Stats()
	}))
	expvar.Publish("goroutines", expvar.Func(func() any {
		return runtime.NumGoroutine()
	}))

	mux := app.mount()

	dispatcherCtx, cancelDispatcher := context.WithCancel(context.Background())
	app.dispatcherCancel = cancelDispatcher
	app.pushClient = newPushHTTPClient()
	go app.runNotificationDispatcher(dispatcherCtx)
	go app.runHardwareLapseSweeper(dispatcherCtx)
	if app.isDemo() {
		if cfg.demo.resetEvery < time.Hour {
			logger.Fatal("DEMO_RESET_HOURS must be at least 1")
		}
		app.rebuildDemo = func(ctx context.Context) (bool, error) {
			return app.rebuildDemoIfOlderThan(ctx, conn, demoRepairCooldown)
		}
		go app.runDemoReset(dispatcherCtx, conn)
	}

	if err := app.run(mux); err != nil {
		logger.Fatalw("server exited with error", "error", err)
	}
}

// organizersOnly allows mail only to existing admins and super admins.
func organizersOnly(s store.Storage) mailer.AllowFunc {
	return func(email string) (bool, error) {
		ctx, cancel := context.WithTimeout(context.Background(), store.QueryTimeoutDuration)
		defer cancel()

		user, err := s.Users.GetByEmail(ctx, email)
		if errors.Is(err, store.ErrNotFound) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		return user.Role == store.RoleAdmin || user.Role == store.RoleSuperAdmin, nil
	}
}
