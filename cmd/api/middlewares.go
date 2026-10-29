package main

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5/middleware"
	"github.com/hackutd/harp/internal/auth"
	"github.com/hackutd/harp/internal/ratelimiter"
	"github.com/hackutd/harp/internal/store"
	"github.com/supertokens/supertokens-golang/recipe/session"
	"github.com/supertokens/supertokens-golang/recipe/session/sessmodels"
)

type contextKey string

const userContextKey contextKey = "user"
const sponsorAccessContextKey contextKey = "sponsorAccess"

// sessionUserIDResolver reports the SuperTokens user ID behind a request, or
// false when the request carries no verifiable session.
type sessionUserIDResolver func(w http.ResponseWriter, r *http.Request) (string, bool)

// supertokensSessionUserID reads the session without requiring one. Only a
// signature-verified access token yields a user ID, so a forged token cannot
// mint its own rate-limit bucket. Missing, expired, or invalid tokens report
// false and the caller falls back to the client IP. Verification is local
// (cached JWKS); no call to the SuperTokens core is made.
func supertokensSessionUserID(w http.ResponseWriter, r *http.Request) (string, bool) {
	optional := false
	sess, err := session.GetSession(r, w, &sessmodels.VerifySessionOptions{
		SessionRequired: &optional,
		AntiCsrfCheck:   &optional,
	})
	if err != nil || sess == nil {
		return "", false
	}
	return sess.GetUserID(), true
}

// Validates HTTP Basic authentication credentials
func (app *application) BasicAuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := r.Header.Get("Authorization")
		if authHeader == "" {
			app.unauthorizedBasicErrorResponse(w, r, fmt.Errorf("authorization header is missing"))
			return
		}

		parts := strings.SplitN(authHeader, " ", 2)
		if len(parts) != 2 || parts[0] != "Basic" {
			app.unauthorizedBasicErrorResponse(w, r, fmt.Errorf("authorization header is malformed"))
			return
		}

		decoded, err := base64.StdEncoding.DecodeString(parts[1])
		if err != nil {
			app.unauthorizedBasicErrorResponse(w, r, err)
			return
		}

		creds := strings.SplitN(string(decoded), ":", 2)
		if len(creds) != 2 || creds[0] != app.config.auth.basic.user || creds[1] != app.config.auth.basic.pass {
			app.unauthorizedBasicErrorResponse(w, r, fmt.Errorf("invalid credentials"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

// Rate limits per signed-in user, falling back to the client IP for requests
// without a verified session. Per-user buckets keep one venue NAT full of
// hackers from exhausting a single shared budget.
func (app *application) RateLimiterMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limiter, key := app.rateLimiterFor(w, r)
		if allow, retryAfter := limiter.Allow(key); !allow {
			seconds := int(math.Ceil(retryAfter.Seconds()))
			if seconds < 1 {
				seconds = 1
			}
			app.rateLimiterExceededResponse(w, r, key, strconv.Itoa(seconds))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Picks the limiter and bucket key for a request: the per-user limiter keyed
// by SuperTokens user ID when a session verifies, else the per-IP limiter.
func (app *application) rateLimiterFor(w http.ResponseWriter, r *http.Request) (ratelimiter.Limiter, string) {
	if app.sessionUserID != nil {
		if userID, ok := app.sessionUserID(w, r); ok {
			if app.photoRateLimiter != nil && isPhotoRequest(r) {
				return app.photoRateLimiter, "photo:" + userID
			}
			return app.rateLimiter, "user:" + userID
		}
	}
	return app.ipRateLimiter, "ip:" + clientIP(r)
}

// isPhotoRequest matches the photo routes a page loads dozens of at once:
// GET /v1/directory/{userID}/photo, GET /v1/hardware/items/{itemID}/photo and
// GET /v1/users/me/photo.
func isPhotoRequest(r *http.Request) bool {
	p := r.URL.Path
	return r.Method == http.MethodGet && strings.HasSuffix(p, "/photo") &&
		(strings.HasPrefix(p, "/v1/directory/") || strings.HasPrefix(p, "/v1/hardware/items/") || p == "/v1/users/me/photo")
}

// cloudflareIPRanges is Cloudflare's published edge ranges
// (https://www.cloudflare.com/ips/), the default CLIENT_IP_HEADER_TRUSTED_CIDRS.
const cloudflareIPRanges = "173.245.48.0/20,103.21.244.0/22,103.22.200.0/22," +
	"103.31.4.0/22,141.101.64.0/18,108.162.192.0/18,190.93.240.0/20," +
	"188.114.96.0/20,197.234.240.0/22,198.41.128.0/17,162.158.0.0/15," +
	"104.16.0.0/13,104.24.0.0/14,172.64.0.0/13,131.0.72.0/22," +
	"2400:cb00::/32,2606:4700::/32,2803:f800::/32,2405:b500::/32," +
	"2405:8100::/32,2a06:98c0::/29,2c0f:f248::/32"

// parseCIDRList parses a comma-separated list of CIDR prefixes.
func parseCIDRList(s string) ([]netip.Prefix, error) {
	var prefixes []netip.Prefix
	for _, part := range strings.Split(s, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		prefix, err := netip.ParsePrefix(part)
		if err != nil {
			return nil, err
		}
		prefixes = append(prefixes, prefix.Masked())
	}
	return prefixes, nil
}

// defaultTrustedProxies is 1 on Cloud Run, whose front end appends the
// connecting address to X-Forwarded-For and hides it from RemoteAddr.
func defaultTrustedProxies() int {
	if os.Getenv("K_SERVICE") != "" {
		return 1
	}
	return 0
}

// clientIPMiddleware picks how the client address is derived, per config.
// First the peer: the X-Forwarded-For entry a known number of proxies deep,
// or the TCP peer when nothing sits in front of the server. Then, if the
// peer is a trusted edge (Cloudflare by default), the single-IP header that
// edge overwrites on every request (CF-Connecting-IP). Forwarded headers
// are never trusted implicitly, since a client can set them freely: a
// request that reaches the server without passing the edge keeps its peer.
func (app *application) clientIPMiddleware() func(http.Handler) http.Handler {
	peer := middleware.ClientIPFromRemoteAddr
	if app.config.clientIP.trustedProxies > 0 {
		peer = middleware.ClientIPFromXFFTrustedProxies(app.config.clientIP.trustedProxies)
	}
	header := app.config.clientIP.header
	trusted := app.config.clientIP.headerTrustedCIDRs
	if header == "" || len(trusted) == 0 {
		return peer
	}
	fromHeader := middleware.ClientIPFromHeader(header)
	return func(next http.Handler) http.Handler {
		withHeader := fromHeader(next)
		return peer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if ip := middleware.GetClientIPAddr(r.Context()); ip.IsValid() && inAnyPrefix(ip, trusted) {
				withHeader.ServeHTTP(w, r)
				return
			}
			next.ServeHTTP(w, r)
		}))
	}
}

func inAnyPrefix(ip netip.Addr, prefixes []netip.Prefix) bool {
	for _, p := range prefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// clientIP prefers the address resolved by the configured ClientIPFrom*
// middleware (see clientIPMiddleware); when that yields nothing the TCP peer
// is used, minus its ephemeral port so one host is one bucket.
func clientIP(r *http.Request) string {
	if ip := middleware.GetClientIP(r.Context()); ip != "" {
		return ip
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// Verifies the SuperTokens session and loads the user into context
func (app *application) AuthRequiredMiddleware(next http.Handler) http.Handler {
	return session.VerifySession(nil, func(w http.ResponseWriter, r *http.Request) {
		sessionContainer := session.GetSessionFromRequestContext(r.Context())
		if sessionContainer == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("session not found"))
			return
		}

		// Google OAuth picture, set in the access token at sign-in (internal/auth)
		accessTokenPayload := sessionContainer.GetAccessTokenPayload()
		var profilePictureURL *string
		if pictureURL, ok := accessTokenPayload["profilePictureUrl"].(string); ok && pictureURL != "" {
			profilePictureURL = &pictureURL
		}

		user, err := app.store.Users.GetBySuperTokensID(r.Context(), sessionContainer.GetUserID())
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				googleEnabled := app.config.supertokens.googleClientID != ""
				// Staging's database is a Neon branch of prod but its SuperTokens
				// core is separate, so returning users arrive with unknown IDs.
				relinkByEmail := app.config.env == "staging"
				user, err = auth.CreateUserFromSession(r.Context(), sessionContainer, app.store, googleEnabled, relinkByEmail, profilePictureURL)
				if err != nil {
					var authErr *auth.AuthMethodMismatchError
					if errors.As(err, &authErr) {
						app.authMethodMismatchResponse(w, r, authErr.Expected, authErr.Got)
						return
					}
					app.internalServerError(w, r, err)
					return
				}
				app.requestLogger(r).Infow("created new user", "user_id", user.ID, "auth_method", user.AuthMethod)
			} else {
				app.internalServerError(w, r, err)
				return
			}
		} else {
			// User exists - update profile picture if it changed
			if user.AuthMethod == store.AuthMethodGoogle && profilePictureURL != nil {
				currentPicture := ""
				if user.ProfilePictureURL != nil {
					currentPicture = *user.ProfilePictureURL
				}
				if *profilePictureURL != currentPicture {
					if err := app.store.Users.UpdateProfilePicture(r.Context(), user.SuperTokensUserID, profilePictureURL); err != nil {
						app.requestLogger(r).Warnw("failed to update profile picture", "error", err, "user_id", user.ID)
					} else {
						user.ProfilePictureURL = profilePictureURL
					}
				}
			}
		}

		// Sync role from DB to session claims if they differ
		if sessionRole, _ := accessTokenPayload["role"].(string); sessionRole != string(user.Role) {
			if err := sessionContainer.MergeIntoAccessTokenPayload(map[string]any{
				"role":         string(user.Role),
				"portalUserId": user.ID,
			}); err != nil {
				app.requestLogger(r).Warnw("failed to sync role to session", "error", err, "user_id", user.ID)
			}
		}

		ctx := context.WithValue(r.Context(), userContextKey, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

var roleLevel = map[store.UserRole]int{
	store.RoleHacker:     1,
	store.RoleAdmin:      2,
	store.RoleSuperAdmin: 3,
	// Sponsors sit outside the hierarchy, so every RequireRoleMiddleware
	// (hacker routes included) turns them away.
	store.RoleSponsor: 0,
}

// Checks if the authenticated user has at least the specified role
func (app *application) RequireRoleMiddleware(minRole store.UserRole) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user := getUserFromContext(r.Context())
			if user == nil {
				app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
				return
			}

			if roleLevel[user.Role] < roleLevel[minRole] {
				app.forbiddenResponse(w, r, fmt.Errorf("insufficient permissions"))
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequireSponsorMiddleware admits sponsors whose access is still active, and
// super admins so they can preview the portal. The sponsor's access entry is
// re-checked on every request, so removing or expiring it locks them out at once.
func (app *application) RequireSponsorMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		switch user.Role {
		case store.RoleSuperAdmin:
			next.ServeHTTP(w, r)
		case store.RoleSponsor:
			access, err := app.store.SponsorAccess.FindActive(r.Context(), user.Email)
			if errors.Is(err, store.ErrNotFound) {
				app.forbiddenResponse(w, r, errors.New("sponsor access has expired"))
				return
			}
			if err != nil {
				app.internalServerError(w, r, err)
				return
			}
			ctx := context.WithValue(r.Context(), sponsorAccessContextKey, access)
			next.ServeHTTP(w, r.WithContext(ctx))
		default:
			app.forbiddenResponse(w, r, fmt.Errorf("insufficient permissions"))
		}
	})
}

// getSponsorAccessFromContext is nil for a super admin previewing the portal.
func getSponsorAccessFromContext(ctx context.Context) *store.SponsorAccess {
	access, _ := ctx.Value(sponsorAccessContextKey).(*store.SponsorAccess)
	return access
}

// sponsorIDFromContext is the signed-in sponsor's ID, or "" for a super admin
// previewing the portal.
func sponsorIDFromContext(ctx context.Context) string {
	if access := getSponsorAccessFromContext(ctx); access != nil {
		return access.SponsorID
	}
	return ""
}

func getUserFromContext(ctx context.Context) *store.User {
	user, _ := ctx.Value(userContextKey).(*store.User)
	return user
}

// Validates the X-API-Key header for public API endpoints
func (app *application) APIKeyMiddleware(next http.Handler) http.Handler {
	expectedKey := []byte(app.config.auth.publicAPIKey)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("X-API-Key")
		if key == "" || subtle.ConstantTimeCompare([]byte(key), expectedKey) != 1 {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("invalid or missing API key"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Blocks schedule mutations by admins when the admin schedule edit setting is disabled.
// Super admins are always allowed.
func (app *application) AdminScheduleEditPermissionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetAdminScheduleEditEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if user.Role == store.RoleAdmin && !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("admin schedule editing is disabled"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

// Checks whether the applications feature is enabled. If not, blocks access to all application-related endpoints for non-super-admins.
func (app *application) ApplicationsEnabledMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetApplicationsEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("applications are currently closed"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

// Checks whether RSVPs are enabled. If not, blocks RSVP submission for non-super-admins.
func (app *application) RSVPEnabledMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetRSVPEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("rsvps are currently closed"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

// Checks whether travel RSVPs are enabled. If not, blocks travel RSVP submission for non-super-admins.
func (app *application) TravelRSVPEnabledMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetTravelRSVPEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("travel rsvps are currently closed"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

func (app *application) AdminSponsorEditPermissionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetAdminSponsorEditEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if user.Role == store.RoleAdmin && !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("admin sponsor editing is disabled"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

func (app *application) AdminFAQEditPermissionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetAdminFAQEditEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if user.Role == store.RoleAdmin && !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("admin FAQ editing is disabled"))
			return
		}

		next.ServeHTTP(w, r)
	})
}

func (app *application) AdminTrackEditPermissionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := getUserFromContext(r.Context())
		if user == nil {
			app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
			return
		}

		if user.Role == store.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}

		enabled, err := app.store.Settings.GetAdminTrackEditEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}

		if user.Role == store.RoleAdmin && !enabled {
			app.forbiddenResponse(w, r, fmt.Errorf("admin track editing is disabled"))
			return
		}

		next.ServeHTTP(w, r)
	})
}
