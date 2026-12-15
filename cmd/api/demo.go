package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"

	"github.com/supertokens/supertokens-golang/recipe/session"

	"github.com/hackutd/harp/internal/db"
	"github.com/hackutd/harp/internal/store"
)

// envDemo is the public demo deployment: visitors sign in as a seeded hacker
// or super admin with one click, no email is delivered, and the data is thrown
// away and seeded again on a timer.
const envDemo = "demo"

func (app *application) isDemo() bool {
	return app.config.env == envDemo
}

// DemoConfigResponse tells the portal whether it is running as the public demo.
type DemoConfigResponse struct {
	Enabled bool `json:"enabled"`
	// ResetHours is how often the demo data is rebuilt. 0 outside the demo.
	ResetHours int `json:"reset_hours"`
}

// DemoLoginPayload picks which demo account to sign in as.
type DemoLoginPayload struct {
	Role store.UserRole `json:"role" validate:"required,oneof=hacker super_admin"`
}

// DemoLoginResponse reports the account the visitor is now signed in as.
type DemoLoginResponse struct {
	Role store.UserRole `json:"role"`
}

// getDemoConfigHandler reports whether this deployment is the public demo
//
//	@Summary		Get demo mode
//	@Description	Reports whether this deployment is the public demo. Unauthenticated so the login page can offer the one-click demo accounts.
//	@Tags			public
//	@Produce		json
//	@Success		200	{object}	DemoConfigResponse
//	@Router			/demo [get]
func (app *application) getDemoConfigHandler(w http.ResponseWriter, r *http.Request) {
	response := DemoConfigResponse{Enabled: app.isDemo()}
	if response.Enabled {
		response.ResetHours = int(app.config.demo.resetEvery / time.Hour)
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// demoLoginHandler signs the visitor in as a seeded demo account
//
//	@Summary		Sign in to the demo
//	@Description	Starts a session as the seeded demo hacker or super admin. The route only exists when ENV=demo.
//	@Tags			public
//	@Accept			json
//	@Produce		json
//	@Param			payload	body		DemoLoginPayload	true	"Demo account to use"
//	@Success		200		{object}	DemoLoginResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Router			/demo/login [post]
func (app *application) demoLoginHandler(w http.ResponseWriter, r *http.Request) {
	// The route is only mounted for the demo; this is a second lock on a
	// handler that hands out super admin.
	if !app.isDemo() {
		app.notFoundResponse(w, r, errors.New("demo mode is off"))
		return
	}

	var payload DemoLoginPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	superTokensID := db.DemoHackerSuperTokensID
	if payload.Role == store.RoleSuperAdmin {
		superTokensID = db.DemoSuperAdminSuperTokensID
	}

	user, err := app.demoAccount(r.Context(), superTokensID, payload.Role)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if user == nil {
		// A visitor deleted the account or changed its role. Nothing else brings
		// it back before the next scheduled reset, so rebuild now.
		rebuilt, err := app.rebuildDemo(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if rebuilt {
			if user, err = app.demoAccount(r.Context(), superTokensID, payload.Role); err != nil {
				app.internalServerError(w, r, err)
				return
			}
		}
		if user == nil {
			writeJSONError(w, http.StatusServiceUnavailable, "the demo is resetting, try again in a minute")
			return
		}
	}

	if err := app.startDemoSession(w, r, superTokensID); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, DemoLoginResponse{Role: user.Role}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// demoAccount returns the seeded demo account, or nil when it is missing or no
// longer has the role it was seeded with.
func (app *application) demoAccount(ctx context.Context, superTokensID string, role store.UserRole) (*store.User, error) {
	user, err := app.store.Users.GetBySuperTokensID(ctx, superTokensID)
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if user.Role != role {
		return nil, nil
	}
	return user, nil
}

// demoRepairCooldown is the least time between rebuilds that a broken demo
// account triggers, so deleting the account in a loop cannot rebuild in a loop.
const demoRepairCooldown = time.Minute

// rebuildDemoIfOlderThan rebuilds the demo data when the last rebuild is older
// than maxAge and no other rebuild is running.
func (app *application) rebuildDemoIfOlderThan(ctx context.Context, conn *sql.DB, maxAge time.Duration) (bool, error) {
	claimed, err := db.ClaimDemoReset(ctx, conn, maxAge)
	if err != nil || !claimed {
		return false, err
	}
	app.logger.Info("rebuilding demo data")
	db.ResetDemo(app.store, conn, app.config.db.addr)
	app.logger.Info("demo data rebuilt")
	return true, nil
}

func createDemoSession(w http.ResponseWriter, r *http.Request, superTokensID string) error {
	_, err := session.CreateNewSession(r, w, "public", superTokensID, nil, nil)
	return err
}

// runDemoReset rebuilds the demo data when it is older than the configured
// age: once at startup, then on a timer. Cloud Run stops idle instances, so the
// startup check is what catches a demo nobody visited overnight.
func (app *application) runDemoReset(ctx context.Context, conn *sql.DB) {
	check := func() {
		maxAge := app.config.demo.resetEvery
		// A release that added a migration rebuilds at once instead of running
		// on the old schema until the next reset.
		behind, err := db.DemoSchemaBehind(ctx, conn)
		if err != nil {
			app.logger.Errorw("demo schema check failed", "error", err)
		} else if behind {
			maxAge = 0
		}
		if _, err := app.rebuildDemoIfOlderThan(ctx, conn, maxAge); err != nil {
			app.logger.Errorw("demo reset check failed", "error", err)
		}
	}

	check()

	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			check()
		}
	}
}
