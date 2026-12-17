package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// ErrDirectoryRequestLimit is returned when a hacker already has the maximum
// number of outgoing connect requests waiting on an answer.
var ErrDirectoryRequestLimit = fmt.Errorf("%w: too many pending connect requests", ErrConflict)

type DirectoryPace string

const (
	PaceVibing   DirectoryPace = "vibing"
	PaceSteady   DirectoryPace = "steady"
	PaceLockedIn DirectoryPace = "locked_in"
	PaceNoSleep  DirectoryPace = "no_sleep"
)

type DirectoryConnectionStatus string

const (
	ConnectionPending  DirectoryConnectionStatus = "pending"
	ConnectionAccepted DirectoryConnectionStatus = "accepted"
	ConnectionDeclined DirectoryConnectionStatus = "declined"
)

// DirectoryContact is one "How to reach you" entry.
type DirectoryContact struct {
	Type  string `json:"type" validate:"required,oneof=phone linkedin instagram other"`
	Label string `json:"label,omitempty" validate:"max=30"`
	Value string `json:"value" validate:"required,max=200"`
}

// DirectoryProfile is the part of a directory card its owner edits.
type DirectoryProfile struct {
	DisplayName *string `json:"display_name"`
	Pronouns    *string `json:"pronouns"`
	// Title is a one-line role for organizers and sponsors; hackers don't set it.
	Title              *string        `json:"title"`
	IcebreakerQuestion *string        `json:"icebreaker_question"`
	IcebreakerAnswer   *string        `json:"icebreaker_answer"`
	Skills             []string       `json:"skills"`
	Interests          []string       `json:"interests"`
	Pace               *DirectoryPace `json:"pace"`
	// TeammatesWanted is how many more teammates they're looking for (0-3).
	TeammatesWanted *int               `json:"teammates_wanted"`
	Contacts        []DirectoryContact `json:"contacts"`
	// HiddenBySelf takes the card out of the directory at the hacker's own
	// request. They can still browse, but not send requests.
	HiddenBySelf bool `json:"hidden_by_self"`
}

// DirectoryConnection is the viewer's side of a connection with a member.
// A declined request reads as pending to its requester: declining is silent.
type DirectoryConnection struct {
	ID        string                    `json:"id"`
	Status    DirectoryConnectionStatus `json:"status"`
	Outgoing  bool                      `json:"outgoing"`
	Note      *string                   `json:"note"`
	CreatedAt time.Time                 `json:"created_at"`
}

// Directory member roles, as shown on a card's badge.
const (
	DirectoryRoleHacker    = "hacker"
	DirectoryRoleOrganizer = "organizer"
	DirectoryRoleSponsor   = "sponsor"
)

// DirectoryMember is one listed member as a particular viewer sees them.
// Discord and Contacts are only filled for the viewer themselves and for
// accepted connections.
type DirectoryMember struct {
	UserID    string  `json:"user_id"`
	FirstName *string `json:"first_name"`
	// Role is hacker, organizer (admin or super admin) or sponsor.
	Role string `json:"role"`
	// Company is the sponsor's company, recorded when they last saved their card.
	Company *string `json:"company"`
	// TeamName and TeamID are the hacker's team, if they're on one.
	TeamName *string `json:"team_name"`
	TeamID   *string `json:"team_id"`
	DirectoryProfile
	Discord           *string              `json:"discord"`
	Hidden            bool                 `json:"hidden"`
	Connection        *DirectoryConnection `json:"connection"`
	PhotoPath         *string              `json:"-"`
	ProfilePictureURL *string              `json:"-"`
}

// DirectoryStatus is what the portal needs on every load: whether to show
// the Directory tab, the welcome flow, and the request badge.
type DirectoryStatus struct {
	Member          bool `json:"member"`
	Welcomed        bool `json:"welcomed"`
	PendingRequests int  `json:"pending_requests"`
}

// DirectorySelf is the extra state behind the profile editor.
type DirectorySelf struct {
	// DiscordLocked is true when Discord comes from the RSVP and can't be
	// edited here. Walk-ins, organizers and sponsors have no RSVP, so they set
	// their own.
	DiscordLocked bool `json:"discord_locked"`
	Hidden        bool `json:"hidden"`
}

// ConnectOutcome says what a connect request did, so the caller knows whom
// to notify.
type ConnectOutcome int

const (
	// ConnectUnchanged: the pair already had a row the request doesn't alter.
	ConnectUnchanged ConnectOutcome = iota
	// ConnectCreated: a new request is waiting on the other person.
	ConnectCreated
	// ConnectAccepted: the other person had already asked, so this connects them.
	ConnectAccepted
)

type DirectoryStore struct {
	db *sql.DB
}

// directoryMembership is the RSVP rule that puts a hacker in the directory:
// a released acceptance with a confirmed RSVP, or a promoted walk-in. It
// expects applications aliased a and walk_ins aliased w.
const directoryMembership = `((a.released_status = 'accepted' AND a.rsvp_status = 'confirmed') OR w.promoted_at IS NOT NULL)`

// GetStatus reports whether userID is a directory member by the hacker RSVP
// rule, whether they've seen the welcome, and how many connect requests are
// waiting on them. Organizers and sponsors are admitted by role, not here.
func (s *DirectoryStore) GetStatus(ctx context.Context, userID string) (*DirectoryStatus, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT
			EXISTS (
				SELECT 1 FROM applications a
				LEFT JOIN walk_ins w ON w.user_id = a.user_id AND w.hackathon_id = a.hackathon_id
				WHERE a.user_id = $1 AND a.hackathon_id = @hackathon_id AND `+directoryMembership+`
			),
			EXISTS (SELECT 1 FROM directory_memberships
			        WHERE user_id = $1 AND hackathon_id = @hackathon_id AND welcomed_at IS NOT NULL),
			(SELECT COUNT(*) FROM directory_connections
			 WHERE addressee_id = $1 AND hackathon_id = @hackathon_id AND status = 'pending')
	`, userID)
	if err != nil {
		return nil, err
	}

	var st DirectoryStatus
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&st.Member, &st.Welcomed, &st.PendingRequests)
	if err != nil {
		return nil, err
	}
	return &st, nil
}

// DirectoryFilter narrows and pages ListMembers. Empty slices match anyone.
type DirectoryFilter struct {
	// Query matches name, pronouns, title, company, skills and interests.
	Query     string
	Interests []string
	Paces     []string
	Teammates []int
	Roles     []string
	Companies []string
	// Tab is "requests" (pending either way, incoming first), "connections"
	// (accepted), "discover" (everyone you aren't connected with), "booth"
	// (who shared at BoothSponsorID's booth) or empty for everyone.
	Tab            string
	BoothSponsorID string
	// TeamIDs narrows to members of these teams.
	TeamIDs []string
	// Seed shuffles the order per browsing session, steady across pages.
	Seed   string
	Limit  int
	Offset int
}

// DirectorySummary describes the whole directory regardless of filters.
type DirectorySummary struct {
	// Listed counts the cards others see, the viewer's own included.
	Listed int
	// Companies are the listed sponsors' companies, for the filter.
	Companies []string
}

// directoryJoins pairs with directoryListed. It expects $1 to be the viewer,
// and the query to go through bindHackathon. p is the card, shared across
// hackathons; dm is its hiding, welcome, team preferences, title and company
// in this one.
const directoryJoins = `
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		LEFT JOIN walk_ins w ON w.user_id = u.id AND w.hackathon_id = @hackathon_id
		LEFT JOIN directory_profiles p ON p.user_id = u.id
		LEFT JOIN directory_memberships dm ON dm.user_id = u.id AND dm.hackathon_id = @hackathon_id
		LEFT JOIN sponsors s ON s.id = dm.sponsor_id`

// directoryListed admits hackers by the RSVP rule, organizers, and sponsors
// whose card records a company. Others only appear once they've saved a card
// with a display name; the viewer ($1) always sees their own.
const directoryListed = `((u.role = 'hacker' AND ` + directoryMembership + `)
				OR u.role IN ('admin', 'super_admin')
				-- A sponsor is listed once a save has recorded their company.
				OR (u.role = 'sponsor' AND (dm.sponsor_id IS NOT NULL OR u.id = $1)))
			AND (u.id = $1 OR COALESCE(p.display_name, '') <> '')`

const directoryHidden = `(COALESCE(dm.hidden_by_admin, false) OR COALESCE(dm.hidden_by_self, false))`

// ListMembers returns one page of the listed members other than the viewer,
// as viewerID sees them, and how many match f in all. Hidden cards (by an
// admin or by themselves) are left out unless includeHidden (organizers).
func (s *DirectoryStore) ListMembers(ctx context.Context, viewerID string, includeHidden bool, f DirectoryFilter) ([]DirectoryMember, int, error) {
	return s.queryMembers(ctx, viewerID, includeHidden, nil, f)
}

// GetMember returns one member as viewerID sees them, hidden or not.
// ErrNotFound when userID isn't a directory member or hasn't set up a card.
func (s *DirectoryStore) GetMember(ctx context.Context, viewerID, userID string) (*DirectoryMember, error) {
	members, _, err := s.queryMembers(ctx, viewerID, true, &userID, DirectoryFilter{Limit: 1})
	if err != nil {
		return nil, err
	}
	if len(members) == 0 {
		return nil, ErrNotFound
	}
	return &members[0], nil
}

// Summarize counts the cards everyone else sees and lists their sponsor
// companies.
func (s *DirectoryStore) Summarize(ctx context.Context, viewerID string) (*DirectorySummary, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT COUNT(*) OVER (), s.name `+directoryJoins+`
		WHERE `+directoryListed+` AND p.display_name <> '' AND NOT `+directoryHidden+`
	`, viewerID)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	sum := &DirectorySummary{Companies: []string{}}
	seen := map[string]bool{}
	for rows.Next() {
		var company sql.NullString
		if err := rows.Scan(&sum.Listed, &company); err != nil {
			return nil, err
		}
		if company.Valid && !seen[company.String] {
			seen[company.String] = true
			sum.Companies = append(sum.Companies, company.String)
		}
	}
	sort.Strings(sum.Companies)
	return sum, rows.Err()
}

// DirectoryTeam is a team as the directory's Teams tab lists it. Members come
// separately, through ListMembers, so hidden cards stay hidden.
type DirectoryTeam struct {
	ID        string
	Name      string
	PhotoPath *string
	// Size counts members; Full also counts unanswered invites, as the cap does.
	Size int
	Full bool
}

// ListTeams returns one page of teams, the viewer's own first and then open
// ones, searched by team name
// or a member's display name. Like ListMembers, a hidden card's name only
// matches with includeHidden (organizers).
func (s *DirectoryStore) ListTeams(ctx context.Context, viewerID string, includeHidden bool, q string, limit, offset int) ([]DirectoryTeam, int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	// $1 is the viewer, for the order and for directoryListed.
	args := []any{viewerID}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	where := "WHERE t.hackathon_id = @hackathon_id"
	if q = strings.TrimSpace(q); q != "" {
		hidden := ""
		if !includeHidden {
			hidden = " AND NOT " + directoryHidden
		}
		like := param("%" + likeEscaper.Replace(q) + "%")
		where += ` AND (t.name ILIKE ` + like + ` OR EXISTS (
			SELECT 1 ` + directoryJoins + `
			JOIN team_members tm ON tm.user_id = u.id
			WHERE tm.team_id = t.id AND ` + directoryListed + `
				AND p.display_name <> ''` + hidden + ` AND p.display_name ILIKE ` + like + `))`
	}

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT t.id, t.name, t.photo_path, n.members, n.members + n.invites >= `+param(TeamMaxSize)+` AS is_full,
			COUNT(*) OVER ()
		FROM teams t
		CROSS JOIN LATERAL (SELECT
			(SELECT COUNT(*) FROM team_members WHERE team_id = t.id) AS members,
			(SELECT COUNT(*) FROM team_invites WHERE team_id = t.id) AS invites) n
		`+where+`
		ORDER BY EXISTS (SELECT 1 FROM team_members WHERE team_id = t.id AND user_id = $1::uuid) DESC,
			is_full, lower(t.name), t.id
		LIMIT `+param(limit)+` OFFSET `+param(offset), args...)
	if err != nil {
		return nil, 0, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	teams := []DirectoryTeam{}
	total := 0
	for rows.Next() {
		var t DirectoryTeam
		if err := rows.Scan(&t.ID, &t.Name, &t.PhotoPath, &t.Size, &t.Full, &total); err != nil {
			return nil, 0, err
		}
		teams = append(teams, t)
	}
	return teams, total, rows.Err()
}

// queryMembers lists members matching f, or just onlyUserID (the viewer
// included) when set, with the total before paging.
func (s *DirectoryStore) queryMembers(ctx context.Context, viewerID string, includeHidden bool, onlyUserID *string, f DirectoryFilter) ([]DirectoryMember, int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	// Each predicate is appended only when it applies. One statement written as
	// ($n IS NULL OR ...) settles on a generic plan that scans every user, even
	// for the single card each photo request looks up (see ApplicationsStore.List).
	args := []any{viewerID}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}

	conds := []string{directoryListed}
	if onlyUserID != nil {
		conds = append(conds, "u.id = "+param(*onlyUserID)+"::uuid")
	} else {
		// Lists leave out the viewer, whose card the portal shows on its own, so
		// a display name is required outright; that lets the planner start from
		// the cards rather than from every user.
		conds = append(conds, "u.id <> $1", "p.display_name <> ''")
		if !includeHidden {
			conds = append(conds, "NOT "+directoryHidden)
		}
	}
	if len(f.Roles) > 0 {
		conds = append(conds, "dr.role = ANY("+param(f.Roles)+"::text[])")
	}
	if len(f.Companies) > 0 {
		conds = append(conds, "s.name = ANY("+param(f.Companies)+"::text[])")
	}
	if len(f.Paces) > 0 {
		conds = append(conds, "dm.pace::text = ANY("+param(f.Paces)+"::text[])")
	}
	if len(f.Teammates) > 0 {
		teammates := make([]int32, len(f.Teammates))
		for i, n := range f.Teammates {
			teammates[i] = int32(n)
		}
		conds = append(conds, "dm.teammates_wanted = ANY("+param(teammates)+"::int[])")
	}
	if len(f.Interests) > 0 {
		conds = append(conds, "p.interests ?| "+param(f.Interests)+"::text[]")
	}
	if len(f.TeamIDs) > 0 {
		conds = append(conds, "tm.team_id = ANY("+param(f.TeamIDs)+"::uuid[])")
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		// skills and interests match as JSON text, so "rust" finds ["Go","Rust"].
		conds = append(conds, `concat_ws(' ', COALESCE(NULLIF(p.display_name, ''), a.responses->>'first_name'),
				p.pronouns, dm.title, s.name, p.skills::text, p.interests::text) ILIKE `+param("%"+likeEscaper.Replace(q)+"%"))
	}
	// A request declined by the viewer is gone; one they sent still reads as pending.
	order := ""
	switch f.Tab {
	case "":
	case "connections":
		conds = append(conds, "c.status = 'accepted'")
	case "requests":
		conds = append(conds, "(c.status = 'pending' OR (c.status = 'declined' AND c.requester_id = $1))")
		// Incoming requests first.
		order = "c.requester_id = $1, "
	case "discover":
		conds = append(conds, "c.status IS DISTINCT FROM 'accepted'")
	case "booth":
		conds = append(conds, "u.id IN (SELECT user_id FROM sponsor_booth_shares WHERE sponsor_id = "+param(f.BoothSponsorID)+"::uuid)")
	default:
		conds = append(conds, "false")
	}

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT u.id, a.responses->>'first_name', dr.role, s.name,
			p.display_name, p.pronouns, dm.title, p.icebreaker_question, p.icebreaker_answer,
			COALESCE(p.skills, '[]'), COALESCE(p.interests, '[]'), dm.pace, dm.teammates_wanted,
			u.photo_path, u.profile_picture_url, COALESCE(dm.hidden_by_admin, false),
			COALESCE(dm.hidden_by_self, false),
			c.id, c.status, c.requester_id = $1, c.note, c.created_at,
			CASE WHEN u.id = $1 OR c.status = 'accepted'
				THEN COALESCE(NULLIF(a.rsvp_responses->>'discord_username', ''), p.discord_username) END,
			CASE WHEN u.id = $1 OR c.status = 'accepted'
				THEN COALESCE(p.contacts, '[]') ELSE '[]' END,
			tt.name::text, tm.team_id,
			COUNT(*) OVER ()
		`+directoryJoins+`
		-- One team per person per hackathon, so these add no rows.
		LEFT JOIN team_members tm ON tm.user_id = u.id AND tm.hackathon_id = @hackathon_id
		LEFT JOIN teams tt ON tt.id = tm.team_id
		CROSS JOIN LATERAL (SELECT CASE WHEN u.role IN ('admin', 'super_admin') THEN 'organizer' ELSE u.role::text END AS role) dr
		LEFT JOIN directory_connections c
			ON c.hackathon_id = @hackathon_id
			AND LEAST(c.requester_id, c.addressee_id) = LEAST(u.id, $1::uuid)
			AND GREATEST(c.requester_id, c.addressee_id) = GREATEST(u.id, $1::uuid)
		WHERE `+strings.Join(conds, "\n\t\t\tAND ")+`
		ORDER BY `+order+`md5(`+param(f.Seed)+`::text || u.id::text), u.id
		LIMIT `+param(f.Limit)+` OFFSET `+param(f.Offset)+`
	`, args...)
	if err != nil {
		return nil, 0, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	members := []DirectoryMember{}
	total := 0
	for rows.Next() {
		var (
			m                           DirectoryMember
			skills, interests, contacts []byte
			connID, connNote            sql.NullString
			connStatus                  sql.NullString
			connOutgoing                sql.NullBool
			connCreated                 sql.NullTime
		)
		if err := rows.Scan(
			&m.UserID, &m.FirstName, &m.Role, &m.Company,
			&m.DisplayName, &m.Pronouns, &m.Title, &m.IcebreakerQuestion, &m.IcebreakerAnswer,
			&skills, &interests, &m.Pace, &m.TeammatesWanted,
			&m.PhotoPath, &m.ProfilePictureURL, &m.Hidden,
			&m.HiddenBySelf,
			&connID, &connStatus, &connOutgoing, &connNote, &connCreated,
			&m.Discord, &contacts, &m.TeamName, &m.TeamID, &total,
		); err != nil {
			return nil, 0, err
		}
		if err := unmarshalDirectoryArrays(&m.DirectoryProfile, skills, interests, contacts); err != nil {
			return nil, 0, err
		}
		if connID.Valid {
			conn := &DirectoryConnection{
				ID:        connID.String,
				Status:    DirectoryConnectionStatus(connStatus.String),
				Outgoing:  connOutgoing.Bool,
				CreatedAt: connCreated.Time,
			}
			if connNote.Valid {
				conn.Note = &connNote.String
			}
			if conn.Status == ConnectionDeclined {
				if conn.Outgoing {
					conn.Status = ConnectionPending
				} else {
					conn = nil
				}
			}
			m.Connection = conn
		}
		members = append(members, m)
	}
	return members, total, rows.Err()
}

func unmarshalDirectoryArrays(p *DirectoryProfile, skills, interests, contacts []byte) error {
	if err := json.Unmarshal(skills, &p.Skills); err != nil {
		return err
	}
	if err := json.Unmarshal(interests, &p.Interests); err != nil {
		return err
	}
	return json.Unmarshal(contacts, &p.Contacts)
}

// GetSelf returns the editor-only state for userID.
func (s *DirectoryStore) GetSelf(ctx context.Context, userID string) (*DirectorySelf, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT COALESCE(a.rsvp_responses->>'discord_username', '') <> '',
			COALESCE(dm.hidden_by_admin, false)
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		LEFT JOIN directory_memberships dm ON dm.user_id = u.id AND dm.hackathon_id = @hackathon_id
		WHERE u.id = $1
	`, userID)
	if err != nil {
		return nil, err
	}

	var self DirectorySelf
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&self.DiscordLocked, &self.Hidden)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &self, nil
}

// UpsertProfile saves userID's profile: the card itself for every hackathon,
// pace, teammates, title and company for this one. It leaves both hide flags
// alone. discordUsername is stored only for members without an RSVP Discord,
// and sponsorID records a sponsor's company; pass nil to leave either alone.
func (s *DirectoryStore) UpsertProfile(ctx context.Context, userID string, p *DirectoryProfile, discordUsername, sponsorID *string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	skills, err := json.Marshal(nonNil(p.Skills))
	if err != nil {
		return err
	}
	interests, err := json.Marshal(nonNil(p.Interests))
	if err != nil {
		return err
	}
	contacts := p.Contacts
	if contacts == nil {
		contacts = []DirectoryContact{}
	}
	contactsJSON, err := json.Marshal(contacts)
	if err != nil {
		return err
	}

	_, err = scoped(s.db).ExecContext(ctx, `
		WITH card AS (
			INSERT INTO directory_profiles (user_id, display_name, pronouns, icebreaker_question, icebreaker_answer,
				skills, interests, contacts, discord_username)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $9, $10)
			ON CONFLICT (user_id) DO UPDATE SET
				display_name = EXCLUDED.display_name,
				pronouns = EXCLUDED.pronouns,
				icebreaker_question = EXCLUDED.icebreaker_question,
				icebreaker_answer = EXCLUDED.icebreaker_answer,
				skills = EXCLUDED.skills,
				interests = EXCLUDED.interests,
				contacts = EXCLUDED.contacts,
				discord_username = COALESCE(EXCLUDED.discord_username, directory_profiles.discord_username)
		)
		INSERT INTO directory_memberships (hackathon_id, user_id, pace, teammates_wanted, title, sponsor_id)
		VALUES (@hackathon_id, $1, $8, $11, $12, $13)
		ON CONFLICT (hackathon_id, user_id) DO UPDATE SET
			pace = EXCLUDED.pace,
			teammates_wanted = EXCLUDED.teammates_wanted,
			title = EXCLUDED.title,
			sponsor_id = COALESCE(EXCLUDED.sponsor_id, directory_memberships.sponsor_id)
	`, userID, p.DisplayName, p.Pronouns, p.IcebreakerQuestion, p.IcebreakerAnswer,
		skills, interests, p.Pace, contactsJSON, discordUsername, p.TeammatesWanted, p.Title, sponsorID)
	return err
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// MarkWelcomed records that userID has seen the directory welcome.
func (s *DirectoryStore) MarkWelcomed(ctx context.Context, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	_, err := scoped(s.db).ExecContext(ctx, `
		INSERT INTO directory_memberships (hackathon_id, user_id, welcomed_at) VALUES (@hackathon_id, $1, now())
		ON CONFLICT (hackathon_id, user_id) DO UPDATE SET welcomed_at = COALESCE(directory_memberships.welcomed_at, now())
	`, userID)
	return err
}

// SetHidden hides or restores a member's card (admin moderation).
func (s *DirectoryStore) SetHidden(ctx context.Context, userID string, hidden bool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	_, err := scoped(s.db).ExecContext(ctx, `
		INSERT INTO directory_memberships (hackathon_id, user_id, hidden_by_admin) VALUES (@hackathon_id, $1, $2)
		ON CONFLICT (hackathon_id, user_id) DO UPDATE SET hidden_by_admin = EXCLUDED.hidden_by_admin
	`, userID, hidden)
	return err
}

// SetHiddenBySelf takes userID's own card out of the directory, or puts it back.
func (s *DirectoryStore) SetHiddenBySelf(ctx context.Context, userID string, hidden bool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	_, err := scoped(s.db).ExecContext(ctx, `
		INSERT INTO directory_memberships (hackathon_id, user_id, hidden_by_self) VALUES (@hackathon_id, $1, $2)
		ON CONFLICT (hackathon_id, user_id) DO UPDATE SET hidden_by_self = EXCLUDED.hidden_by_self
	`, userID, hidden)
	return err
}

// Connect asks addresseeID to connect with requesterID. If the addressee had
// already asked (even if the requester declined back then), the two are
// connected right away. A repeat request changes nothing, so a declined
// request stays silently "pending". At most maxPending of the requester's
// requests may be waiting on an answer.
func (s *DirectoryStore) Connect(ctx context.Context, requesterID, addresseeID string, note *string, maxPending int) (ConnectOutcome, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return ConnectUnchanged, err
	}
	defer tx.Rollback()

	var (
		existingID        string
		existingRequester string
		existingStatus    DirectoryConnectionStatus
	)
	err = scoped(tx).QueryRowContext(ctx, `
		SELECT id, requester_id, status FROM directory_connections
		WHERE hackathon_id = @hackathon_id
		  AND LEAST(requester_id, addressee_id) = LEAST($1::uuid, $2::uuid)
		  AND GREATEST(requester_id, addressee_id) = GREATEST($1::uuid, $2::uuid)
		FOR UPDATE
	`, requesterID, addresseeID).Scan(&existingID, &existingRequester, &existingStatus)
	switch {
	case err == nil:
		if existingRequester == addresseeID && existingStatus != ConnectionAccepted {
			if _, err := tx.ExecContext(ctx, `
				UPDATE directory_connections SET status = 'accepted', responded_at = now() WHERE id = $1
			`, existingID); err != nil {
				return ConnectUnchanged, err
			}
			return ConnectAccepted, tx.Commit()
		}
		return ConnectUnchanged, tx.Commit()
	case !errors.Is(err, sql.ErrNoRows):
		return ConnectUnchanged, err
	}

	// Declined requests still read as pending to the requester, so they count.
	var pending int
	if err := scoped(tx).QueryRowContext(ctx, `
		SELECT COUNT(*) FROM directory_connections
		WHERE requester_id = $1 AND hackathon_id = @hackathon_id AND status IN ('pending', 'declined')
	`, requesterID).Scan(&pending); err != nil {
		return ConnectUnchanged, err
	}
	if pending >= maxPending {
		return ConnectUnchanged, ErrDirectoryRequestLimit
	}

	if _, err := scoped(tx).ExecContext(ctx, `
		INSERT INTO directory_connections (hackathon_id, requester_id, addressee_id, note) VALUES (@hackathon_id, $1, $2, $3)
	`, requesterID, addresseeID, note); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ConnectUnchanged, ErrConflict
		}
		return ConnectUnchanged, err
	}
	return ConnectCreated, tx.Commit()
}

// RespondToConnection accepts or declines a pending request addressed to
// addresseeID and returns who asked. ErrNotFound when there is no such
// pending request.
func (s *DirectoryStore) RespondToConnection(ctx context.Context, connectionID, addresseeID string, accept bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	status := ConnectionDeclined
	if accept {
		status = ConnectionAccepted
	}
	var requesterID string
	err := scoped(s.db).QueryRowContext(ctx, `
		UPDATE directory_connections SET status = $3, responded_at = now()
		WHERE id = $1 AND addressee_id = $2 AND hackathon_id = @hackathon_id AND status = 'pending'
		RETURNING requester_id
	`, connectionID, addresseeID, status).Scan(&requesterID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", err
	}
	return requesterID, nil
}

// DeleteConnection withdraws a request or removes a connection userID is
// part of.
// shortcut: withdrawing deletes the row, so the requester may ask again
// afterwards; keep a tombstone if re-asking turns into spam.
func (s *DirectoryStore) DeleteConnection(ctx context.Context, connectionID, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `
		DELETE FROM directory_connections
		WHERE id = $1 AND hackathon_id = @hackathon_id AND (requester_id = $2 OR addressee_id = $2)
	`, connectionID, userID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
