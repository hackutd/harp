package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// TeamMaxSize caps a team, pending invites included.
const TeamMaxSize = 4

// Team refusals, each worded for the hacker who hit it.
var (
	ErrTeamNameTaken     = errors.New("that team name is taken")
	ErrTeamFull          = fmt.Errorf("a team has at most %d people, invites included", TeamMaxSize)
	ErrAlreadyOnTeam     = errors.New("you're already on a team")
	ErrTeamAlreadyMember = errors.New("they're already on your team")
	ErrTeamAlreadyInvite = errors.New("they already have an invite from your team")
)

// TeamMember is someone on a team, shaped like a hardware request member so
// the desks and the profile show people the same way.
type TeamMember = HardwareRequestMember

// TeamInvite is an invite waiting on its invitee.
type TeamInvite struct {
	ID            string  `json:"id"`
	TeamID        string  `json:"team_id"`
	TeamName      string  `json:"team_name"`
	TeamPhotoPath *string `json:"-"`
	// TeamSize is how many people are on the team now.
	TeamSize         int       `json:"team_size"`
	InviteeID        string    `json:"invitee_id"`
	InviteeEmail     string    `json:"invitee_email"`
	InviteeFirstName *string   `json:"invitee_first_name"`
	InviteeLastName  *string   `json:"invitee_last_name"`
	InviterEmail     *string   `json:"inviter_email"`
	InviterFirstName *string   `json:"inviter_first_name"`
	CreatedAt        time.Time `json:"created_at"`
}

type Team struct {
	ID        string       `json:"id"`
	Name      string       `json:"name"`
	PhotoPath *string      `json:"-"`
	CreatedAt time.Time    `json:"created_at"`
	UpdatedAt time.Time    `json:"updated_at"`
	Members   []TeamMember `json:"members"`
	// Invites are the ones the team sent that are still unanswered.
	Invites []TeamInvite `json:"invites"`
}

type TeamsStore struct {
	db *sql.DB
}

const teamInviteSelect = `
	SELECT i.id, t.id, t.name, t.photo_path,
	       (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id),
	       u.id, u.email, a.responses->>'first_name', a.responses->>'last_name',
	       inv.email, ia.responses->>'first_name', i.created_at
	FROM team_invites i
	JOIN teams t ON t.id = i.team_id
	JOIN users u ON u.id = i.invitee_id
	LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
	LEFT JOIN users inv ON inv.id = i.inviter_id
	LEFT JOIN applications ia ON ia.user_id = inv.id AND ia.hackathon_id = @hackathon_id`

func (s *TeamsStore) queryInvites(ctx context.Context, where string, args ...any) ([]TeamInvite, error) {
	query, args, err := bindHackathon(ctx, s.db,
		teamInviteSelect+` WHERE (`+where+`) AND t.hackathon_id = @hackathon_id ORDER BY i.created_at`, args...)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	invites := []TeamInvite{}
	for rows.Next() {
		var i TeamInvite
		if err := rows.Scan(&i.ID, &i.TeamID, &i.TeamName, &i.TeamPhotoPath, &i.TeamSize,
			&i.InviteeID, &i.InviteeEmail, &i.InviteeFirstName, &i.InviteeLastName,
			&i.InviterEmail, &i.InviterFirstName, &i.CreatedAt); err != nil {
			return nil, err
		}
		invites = append(invites, i)
	}
	return invites, rows.Err()
}

// attachMembersAndInvites fills in each team's members and sent invites.
func (s *TeamsStore) attachMembersAndInvites(ctx context.Context, teams []Team) error {
	if len(teams) == 0 {
		return nil
	}
	ids := make([]string, len(teams))
	byID := make(map[string]*Team, len(teams))
	for i := range teams {
		ids[i] = teams[i].ID
		teams[i].Members = []TeamMember{}
		teams[i].Invites = []TeamInvite{}
		byID[teams[i].ID] = &teams[i]
	}

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT m.team_id, u.id, u.email, a.responses->>'first_name', a.responses->>'last_name',
		       EXISTS (SELECT 1 FROM scans s WHERE s.user_id = u.id AND s.hackathon_id = @hackathon_id AND s.scan_type IN (`+checkInScanTypesSQL+`)),
		       u.photo_path, u.profile_picture_url
		FROM team_members m
		JOIN users u ON u.id = m.user_id
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		WHERE m.team_id = ANY($1::uuid[])
		ORDER BY m.joined_at, u.email
	`, ids)
	if err != nil {
		return err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var teamID string
		var m TeamMember
		if err := rows.Scan(&teamID, &m.UserID, &m.Email, &m.FirstName, &m.LastName, &m.CheckedIn,
			&m.PhotoPath, &m.ProfilePictureURL); err != nil {
			return err
		}
		byID[teamID].Members = append(byID[teamID].Members, m)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	invites, err := s.queryInvites(ctx, `i.team_id = ANY($1::uuid[])`, ids)
	if err != nil {
		return err
	}
	for _, i := range invites {
		byID[i.TeamID].Invites = append(byID[i.TeamID].Invites, i)
	}
	return nil
}

func (s *TeamsStore) queryTeams(ctx context.Context, tail string, args ...any) ([]Team, error) {
	query, args, err := bindHackathon(ctx, s.db, `SELECT t.id, t.name, t.photo_path, t.created_at, t.updated_at FROM teams t `+tail, args...)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	teams := []Team{}
	for rows.Next() {
		var t Team
		if err := rows.Scan(&t.ID, &t.Name, &t.PhotoPath, &t.CreatedAt, &t.UpdatedAt); err != nil {
			return nil, err
		}
		teams = append(teams, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return teams, s.attachMembersAndInvites(ctx, teams)
}

func (s *TeamsStore) Get(ctx context.Context, teamID string) (*Team, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	teams, err := s.queryTeams(ctx, `WHERE t.id = $1 AND t.hackathon_id = @hackathon_id`, teamID)
	if err != nil {
		return nil, err
	}
	if len(teams) == 0 {
		return nil, ErrNotFound
	}
	return &teams[0], nil
}

// GetForUser returns the team userID is on; ErrNotFound when none.
func (s *TeamsStore) GetForUser(ctx context.Context, userID string) (*Team, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	teams, err := s.queryTeams(ctx, `
		JOIN team_members m ON m.team_id = t.id
		WHERE m.user_id = $1 AND m.hackathon_id = @hackathon_id`, userID)
	if err != nil {
		return nil, err
	}
	if len(teams) == 0 {
		return nil, ErrNotFound
	}
	return &teams[0], nil
}

// Create makes a team with userID as its one member.
func (s *TeamsStore) Create(ctx context.Context, userID, name string) (*Team, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var onTeam bool
	if err := scoped(tx).QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM team_members WHERE user_id = $1 AND hackathon_id = @hackathon_id)`, userID,
	).Scan(&onTeam); err != nil {
		return nil, err
	}
	if onTeam {
		return nil, ErrAlreadyOnTeam
	}
	var id string
	if err := scoped(tx).QueryRowContext(ctx,
		`INSERT INTO teams (hackathon_id, name) VALUES (@hackathon_id, $1) RETURNING id`, name,
	).Scan(&id); err != nil {
		if isUniqueViolation(err) {
			return nil, ErrTeamNameTaken
		}
		return nil, err
	}
	if _, err := scoped(tx).ExecContext(ctx,
		`INSERT INTO team_members (hackathon_id, team_id, user_id) VALUES (@hackathon_id, $1, $2)`, id, userID,
	); err != nil {
		// Two creates for the same hacker at once: the other one won.
		if isUniqueViolation(err) {
			return nil, ErrAlreadyOnTeam
		}
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// EnsureForUser returns userID's team, first making them a team of one named
// baseName (then "baseName 2", "baseName 3"... when taken).
func (s *TeamsStore) EnsureForUser(ctx context.Context, userID, baseName string) (*Team, error) {
	for n := 1; n <= 50; n++ {
		team, err := s.GetForUser(ctx, userID)
		if !errors.Is(err, ErrNotFound) {
			return team, err
		}
		name := baseName
		if n > 1 {
			name = fmt.Sprintf("%s %d", baseName, n)
		}
		team, err = s.Create(ctx, userID, name)
		if errors.Is(err, ErrTeamNameTaken) || errors.Is(err, ErrAlreadyOnTeam) {
			continue
		}
		return team, err
	}
	return nil, ErrTeamNameTaken
}

func (s *TeamsStore) Rename(ctx context.Context, teamID, name string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `UPDATE teams SET name = $1 WHERE id = $2 AND hackathon_id = @hackathon_id`, name, teamID)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrTeamNameTaken
		}
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotFound
	}
	return nil
}

// SetPhoto replaces the team photo (nil removes it) and returns the old path.
func (s *TeamsStore) SetPhoto(ctx context.Context, teamID string, photoPath *string) (*string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var previous *string
	err := scoped(s.db).QueryRowContext(ctx, `
		WITH old AS (SELECT photo_path FROM teams WHERE id = $2 FOR UPDATE)
		UPDATE teams SET photo_path = $1
		WHERE id = $2 AND hackathon_id = @hackathon_id
		RETURNING (SELECT photo_path FROM old)
	`, photoPath, teamID).Scan(&previous)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return previous, err
}

// lockTeam locks a team row so its size can't change under a check.
func lockTeam(ctx context.Context, tx *sql.Tx, teamID string) error {
	err := scoped(tx).QueryRowContext(ctx, `SELECT id FROM teams WHERE id = $1 AND hackathon_id = @hackathon_id FOR UPDATE`, teamID).Scan(&teamID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// Invite asks inviteeID to join teamID. Members and unanswered invites
// together stay within TeamMaxSize.
func (s *TeamsStore) Invite(ctx context.Context, teamID, inviterID, inviteeID string) (*TeamInvite, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if err := lockTeam(ctx, tx, teamID); err != nil {
		return nil, err
	}
	var size int
	var member bool
	if err := tx.QueryRowContext(ctx, `
		SELECT (SELECT COUNT(*) FROM team_members WHERE team_id = $1)
		     + (SELECT COUNT(*) FROM team_invites WHERE team_id = $1),
		       EXISTS (SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2)
	`, teamID, inviteeID).Scan(&size, &member); err != nil {
		return nil, err
	}
	if member {
		return nil, ErrTeamAlreadyMember
	}
	if size >= TeamMaxSize {
		return nil, ErrTeamFull
	}
	var id string
	if err := tx.QueryRowContext(ctx, `
		INSERT INTO team_invites (team_id, inviter_id, invitee_id) VALUES ($1, $2, $3) RETURNING id
	`, teamID, inviterID, inviteeID).Scan(&id); err != nil {
		if isUniqueViolation(err) {
			return nil, ErrTeamAlreadyInvite
		}
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	invites, err := s.queryInvites(ctx, `i.id = $1`, id)
	if err != nil {
		return nil, err
	}
	if len(invites) == 0 {
		return nil, ErrNotFound
	}
	return &invites[0], nil
}

// CancelInvite withdraws an invite teamID sent.
func (s *TeamsStore) CancelInvite(ctx context.Context, teamID, inviteID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := s.db.ExecContext(ctx, `DELETE FROM team_invites WHERE id = $1 AND team_id = $2`, inviteID, teamID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ListInvitesFor returns the invites waiting on userID.
func (s *TeamsStore) ListInvitesFor(ctx context.Context, userID string) ([]TeamInvite, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return s.queryInvites(ctx, `i.invitee_id = $1`, userID)
}

// leaveTeam takes userID off whatever team they're on, deleting the team if
// that empties it. It returns the deleted team's photo path, for the caller
// to remove from storage once the transaction commits.
func leaveTeam(ctx context.Context, tx *sql.Tx, userID string) (*string, error) {
	var teamID string
	err := scoped(tx).QueryRowContext(ctx,
		`DELETE FROM team_members WHERE user_id = $1 AND hackathon_id = @hackathon_id RETURNING team_id`, userID,
	).Scan(&teamID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var photo *string
	err = tx.QueryRowContext(ctx, `
		DELETE FROM teams WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = $1)
		RETURNING photo_path
	`, teamID).Scan(&photo)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return photo, err
}

// AcceptInvite moves userID onto the inviting team, off any team they were
// on, and drops every other invite waiting on them. oldPhoto is the photo of
// the team they left, when leaving deleted it.
func (s *TeamsStore) AcceptInvite(ctx context.Context, inviteID, userID string) (team *Team, oldPhoto *string, err error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()

	var teamID string
	err = scoped(tx).QueryRowContext(ctx, `
		SELECT i.team_id FROM team_invites i JOIN teams t ON t.id = i.team_id
		WHERE i.id = $1 AND i.invitee_id = $2 AND t.hackathon_id = @hackathon_id`, inviteID, userID).Scan(&teamID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	if err := lockTeam(ctx, tx, teamID); err != nil {
		return nil, nil, err
	}
	var members int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM team_members WHERE team_id = $1`, teamID).Scan(&members); err != nil {
		return nil, nil, err
	}
	if members >= TeamMaxSize {
		return nil, nil, ErrTeamFull
	}
	if oldPhoto, err = leaveTeam(ctx, tx, userID); err != nil {
		return nil, nil, err
	}
	if _, err := scoped(tx).ExecContext(ctx,
		`INSERT INTO team_members (hackathon_id, team_id, user_id) VALUES (@hackathon_id, $1, $2)`, teamID, userID,
	); err != nil {
		return nil, nil, err
	}
	if _, err := scoped(tx).ExecContext(ctx, `
		DELETE FROM team_invites
		WHERE invitee_id = $1 AND team_id IN (SELECT id FROM teams WHERE hackathon_id = @hackathon_id)`, userID,
	); err != nil {
		return nil, nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}
	team, err = s.Get(ctx, teamID)
	return team, oldPhoto, err
}

// DeclineInvite drops an invite waiting on userID. The team isn't told.
func (s *TeamsStore) DeclineInvite(ctx context.Context, inviteID, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `
		DELETE FROM team_invites
		WHERE id = $1 AND invitee_id = $2 AND team_id IN (SELECT id FROM teams WHERE hackathon_id = @hackathon_id)`,
		inviteID, userID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RemoveMember takes userID off teamID when they leave voluntarily. A team
// left empty is deleted, and its photo path returned for storage cleanup.
func (s *TeamsStore) RemoveMember(ctx context.Context, teamID, userID string) (*string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var onTeam bool
	if err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2)
	`, teamID, userID).Scan(&onTeam); err != nil {
		return nil, err
	}
	if !onTeam {
		return nil, ErrNotFound
	}
	photo, err := leaveTeam(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	return photo, tx.Commit()
}

// teamListLimit bounds the organizer list.
// shortcut: no pagination, an event has a few hundred teams; page it if one ever nears this.
const teamListLimit = 1000

// List returns teams for organizers, searched by team name or a member's
// name or email, largest teams first.
func (s *TeamsStore) List(ctx context.Context, q string) ([]Team, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return s.queryTeams(ctx, `
		WHERE t.hackathon_id = @hackathon_id AND ($1 = ''
		   OR t.name ILIKE '%' || $1 || '%'
		   OR EXISTS (
		       SELECT 1 FROM team_members m
		       JOIN users u ON u.id = m.user_id
		       LEFT JOIN applications a ON a.user_id = m.user_id AND a.hackathon_id = @hackathon_id
		       WHERE m.team_id = t.id
		         AND (u.email ILIKE '%' || $1 || '%'
		              OR concat_ws(' ', a.responses->>'first_name', a.responses->>'last_name') ILIKE '%' || $1 || '%')))
		ORDER BY (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) DESC, lower(t.name)
		LIMIT $2`, strings.TrimSpace(q), teamListLimit)
}
