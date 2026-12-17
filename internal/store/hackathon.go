package store

import (
	"context"
	"database/sql"
	"sync"
	"time"
)

type HackathonStore struct {
	db *sql.DB
	// settings is held only so a reset can drop the settings cache: the reset
	// writes applications_enabled and friends straight through its own
	// transaction, where the store's own invalidation never runs.
	settings *SettingsStore

	mu             sync.Mutex
	currentID      string
	currentExpires time.Time
}

// Hackathon is one hackathon as the super admin list shows it. Name and dates
// come from its own settings, so they are empty until someone sets them.
type Hackathon struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	StartDate *string   `json:"start_date"`
	EndDate   *string   `json:"end_date"`
	IsCurrent bool      `json:"is_current"`
	CreatedAt time.Time `json:"created_at"`
}

// CurrentID returns the current hackathon's id. Every request asks for it, so
// it is cached for as long as a setting is (settingsCacheTTL).
func (s *HackathonStore) CurrentID(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.currentID != "" && time.Now().Before(s.currentExpires) {
		return s.currentID, nil
	}

	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	id, err := currentHackathonID(ctx, s.db)
	if err != nil {
		return "", err
	}
	s.currentID, s.currentExpires = id, time.Now().Add(settingsCacheTTL)
	return id, nil
}

// List returns every hackathon, the current one first, then newest first.
func (s *HackathonStore) List(ctx context.Context) ([]Hackathon, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := s.db.QueryContext(ctx, `
		SELECT h.id, COALESCE(n.value #>> '{}', ''), d.value->>'start_date', d.value->>'end_date',
		       h.is_current, h.created_at
		FROM hackathons h
		LEFT JOIN settings n ON n.hackathon_id = h.id AND n.key = $1
		LEFT JOIN settings d ON d.hackathon_id = h.id AND d.key = $2
		ORDER BY h.is_current DESC, h.created_at DESC
	`, SettingsKeyHackathonName, SettingsKeyHackathonDateRange)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	hackathons := []Hackathon{}
	for rows.Next() {
		var h Hackathon
		if err := rows.Scan(&h.ID, &h.Name, &h.StartDate, &h.EndDate, &h.IsCurrent, &h.CreatedAt); err != nil {
			return nil, err
		}
		hackathons = append(hackathons, h)
	}
	return hackathons, rows.Err()
}

// ResetOptions selects which domains of hackathon data a reset clears.
type ResetOptions struct {
	Applications  bool
	Scans         bool
	ScanTypes     bool
	Schedule      bool
	Notifications bool
	Settings      bool
	Sponsors      bool
	FAQs          bool
	Referrals     bool
	Config        bool
}

// Any reports whether at least one domain is selected.
func (o ResetOptions) Any() bool {
	return o.Applications || o.Scans || o.ScanTypes || o.Schedule ||
		o.Notifications || o.Settings || o.Sponsors || o.FAQs || o.Referrals || o.Config
}

// ResetPaths holds the storage objects a reset orphaned, by kind, so the caller
// can delete them once the rows pointing at them are gone.
type ResetPaths struct {
	Resumes        []string
	TravelReceipts []string
}

// Reset resets the selected domains of hackathon data in a single transaction.
// Returns the uploaded files that should be deleted from storage if
// applications were reset.
func (s *HackathonStore) Reset(ctx context.Context, opts ResetOptions) (*ResetPaths, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2) // Longer timeout for bulk operations
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	paths := &ResetPaths{}

	if opts.Applications {
		// Collect uploaded file paths before truncation
		paths.Resumes, err = collectResumePaths(ctx, tx)
		if err != nil {
			return nil, err
		}

		paths.TravelReceipts, err = collectTravelReceiptPaths(ctx, tx)
		if err != nil {
			return nil, err
		}

		// CASCADE picks up application_reviews and decision_release_items.
		// walk_ins is listed explicitly: it references users rather than
		// applications, so nothing cascades to it, yet every walk-in row owns
		// the waitlisted application it created. Leaving the queue behind would
		// orphan those rows and permanently block re-queuing, since Enqueue
		// inserts ON CONFLICT (user_id) DO NOTHING. decision_releases goes too:
		// the decisions it published are gone, and the next cycle's undo must
		// not reach back into this one.
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE applications, walk_ins, decision_releases CASCADE"); err != nil {
			return nil, err
		}

		// The directory is gated on this cycle's RSVPs, so its connections go
		// with them. Profiles belong to the user and survive, but the next
		// cycle's welcome plays again.
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE directory_connections, user_notifications"); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE directory_memberships SET welcomed_at = NULL"); err != nil {
			return nil, err
		}
		// Judging tables are this cycle's projects.
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE jury_tables"); err != nil {
			return nil, err
		}

		// Hardware requests are this cycle's teams borrowing; the inventory
		// itself carries over to the next hackathon.
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE hardware_requests CASCADE"); err != nil {
			return nil, err
		}
		// Likewise print jobs; the printers stay. Their STLs go with the
		// prefix sweep in deleteHackathonUploads.
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE print_jobs CASCADE"); err != nil {
			return nil, err
		}
		// Teams are this cycle's too. DELETE, not TRUNCATE: claimed sponsor
		// codes reference them, and only DELETE keeps those rows (so their
		// codes are never handed out again).
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE code_requests"); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM teams"); err != nil {
			return nil, err
		}

		// Do not leave the public form open against an empty application table.
		// A full reset also closes it through resetHackathonConfig below, but the
		// applications option is independently callable.
		if !opts.Config {
			if err := closeApplications(ctx, tx); err != nil {
				return nil, err
			}
		}
	}

	if opts.Scans {
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE scans"); err != nil {
			return nil, err
		}
	}

	if opts.ScanTypes {
		if err := resetScanTypes(ctx, tx); err != nil {
			return nil, err
		}
	}

	if opts.Schedule {
		// DELETE, not TRUNCATE: scheduled_notifications.schedule_id references
		// schedule, and only DELETE fires its ON DELETE CASCADE.
		if _, err := tx.ExecContext(ctx, "DELETE FROM schedule"); err != nil {
			return nil, err
		}
	}

	if opts.Notifications {
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE scheduled_notifications"); err != nil {
			return nil, err
		}
	}

	if opts.Sponsors {
		// Logos live in the logo_data column as base64, so they go with the row.
		// DELETE, not TRUNCATE: sponsor_access and the sponsor notes and stars
		// reference sponsors, and only DELETE fires their ON DELETE CASCADE.
		if _, err := tx.ExecContext(ctx, "DELETE FROM sponsors"); err != nil {
			return nil, err
		}
	}

	if opts.FAQs {
		if _, err := tx.ExecContext(ctx, "TRUNCATE TABLE faqs"); err != nil {
			return nil, err
		}
	}

	if opts.Referrals {
		// DELETE, not TRUNCATE: applications.referral_id and users.referral_id
		// reference referrals, and only DELETE fires their ON DELETE SET NULL. TRUNCATE ... CASCADE would empty
		// users. pending_referrals goes with it through its ON DELETE CASCADE.
		if _, err := tx.ExecContext(ctx, "DELETE FROM referrals"); err != nil {
			return nil, err
		}
	}

	// scan_stats is a denormalized cache of the scans table, so it has to go
	// whenever the rows it counts do — otherwise the dashboard keeps reporting
	// check-in and meal counts for scans that no longer exist. Dropping a scan
	// type also strands its bucket in the cache.
	if opts.Scans || opts.ScanTypes || opts.Settings {
		if err := resetScanStats(ctx, tx); err != nil {
			return nil, err
		}
	}

	if opts.Settings {
		if err := resetReviewAssignmentToggle(ctx, tx); err != nil {
			return nil, err
		}
	}

	if opts.Config {
		if err := resetHackathonConfig(ctx, tx); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	if s.settings != nil {
		s.settings.invalidateAll()
	}

	return paths, nil
}

// collectResumePaths reads every non-empty resume path so the objects can be
// removed from storage once the rows pointing at them are gone.
func collectResumePaths(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx, "SELECT resume_path FROM applications WHERE resume_path IS NOT NULL AND resume_path <> ''")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var paths []string
	for rows.Next() {
		var path string
		if err := rows.Scan(&path); err != nil {
			return nil, err
		}
		paths = append(paths, path)
	}

	return paths, rows.Err()
}

// collectTravelReceiptPaths reads every uploaded travel receipt so the objects
// can be removed from storage along with the applications that referenced them.
func collectTravelReceiptPaths(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx,
		"SELECT UNNEST(travel_receipt_paths) FROM applications WHERE ARRAY_LENGTH(travel_receipt_paths, 1) > 0")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var paths []string
	for rows.Next() {
		var path string
		if err := rows.Scan(&path); err != nil {
			return nil, err
		}
		paths = append(paths, path)
	}

	return paths, rows.Err()
}
