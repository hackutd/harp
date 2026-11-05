package store

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"testing"
)

// seedTeam makes a team of userIDs, the first its creator, and returns its id.
func seedTeam(t *testing.T, db *sql.DB, name string, userIDs ...string) string {
	t.Helper()
	ctx := context.Background()
	team, err := (&TeamsStore{db: db}).Create(ctx, userIDs[0], name)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range userIDs[1:] {
		if _, err := db.ExecContext(ctx, `INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)`, team.ID, id); err != nil {
			t.Fatal(err)
		}
	}
	return team.ID
}

func seedTeamsIntegration(t *testing.T) *TeamsStore {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	return &TeamsStore{db: db}
}

func TestIntegrationTeamInvites(t *testing.T) {
	s := seedTeamsIntegration(t)
	ctx := context.Background()

	alpha, err := s.Create(ctx, hwAlice, "Alpha")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, hwBob, "ALPHA"); !errors.Is(err, ErrTeamNameTaken) {
		t.Fatalf("a name differing only in case: err = %v, want ErrTeamNameTaken", err)
	}
	if _, err := s.Create(ctx, hwAlice, "Second"); !errors.Is(err, ErrAlreadyOnTeam) {
		t.Fatalf("a second team: err = %v, want ErrAlreadyOnTeam", err)
	}
	beta, err := s.Create(ctx, hwBob, "Beta")
	if err != nil {
		t.Fatal(err)
	}

	// Carol gets invites from both; accepting one drops the other.
	if _, err := s.Invite(ctx, alpha.ID, hwAlice, hwCarol); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Invite(ctx, alpha.ID, hwAlice, hwCarol); !errors.Is(err, ErrTeamAlreadyInvite) {
		t.Fatalf("inviting twice: err = %v, want ErrTeamAlreadyInvite", err)
	}
	if _, err := s.Invite(ctx, alpha.ID, hwAlice, hwAlice); !errors.Is(err, ErrTeamAlreadyMember) {
		t.Fatalf("inviting a member: err = %v, want ErrTeamAlreadyMember", err)
	}
	if _, err := s.Invite(ctx, beta.ID, hwBob, hwCarol); err != nil {
		t.Fatal(err)
	}
	invites, err := s.ListInvitesFor(ctx, hwCarol)
	if err != nil || len(invites) != 2 {
		t.Fatalf("Carol's invites = %+v, %v; want 2", invites, err)
	}
	if invites[0].TeamName != "Alpha" || invites[0].InviterFirstName == nil || *invites[0].InviterFirstName != "Alice" || invites[0].TeamSize != 1 {
		t.Fatalf("first invite = %+v", invites[0])
	}

	joined, oldPhoto, err := s.AcceptInvite(ctx, invites[0].ID, hwCarol)
	if err != nil || oldPhoto != nil {
		t.Fatalf("accepting = %v, %v; want no old team photo", oldPhoto, err)
	}
	if len(joined.Members) != 2 || len(joined.Invites) != 0 {
		t.Fatalf("after accepting: %+v", joined)
	}
	if left, err := s.ListInvitesFor(ctx, hwCarol); err != nil || len(left) != 0 {
		t.Fatalf("Carol's invites after joining = %+v, %v; want none", left, err)
	}

	// Bob accepting an invite to Alpha leaves Beta empty, so it goes, and
	// its photo is handed back for storage cleanup.
	betaPhoto := "team-photos/beta.webp"
	if _, err := s.SetPhoto(ctx, beta.ID, &betaPhoto); err != nil {
		t.Fatal(err)
	}
	inv, err := s.Invite(ctx, alpha.ID, hwCarol, hwBob)
	if err != nil {
		t.Fatal(err)
	}
	if _, oldPhoto, err := s.AcceptInvite(ctx, inv.ID, hwBob); err != nil || oldPhoto == nil || *oldPhoto != betaPhoto {
		t.Fatalf("Bob accepting = %v, %v; want Beta's photo back", oldPhoto, err)
	}
	if _, err := s.Get(ctx, beta.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("emptied team: err = %v, want ErrNotFound", err)
	}

	// Three members and one invite fill Alpha.
	if _, err := s.Invite(ctx, alpha.ID, hwAlice, hwAdmin); err != nil {
		t.Fatal(err)
	}
	other, err := s.EnsureForUser(ctx, hwAdmin, "Alpha")
	if err != nil {
		t.Fatal(err)
	}
	if other.Name != "Alpha 2" {
		t.Fatalf("EnsureForUser name = %q, want Alpha 2", other.Name)
	}
	if again, err := s.EnsureForUser(ctx, hwAdmin, "Alpha"); err != nil || again.ID != other.ID {
		t.Fatalf("EnsureForUser again = %+v, %v; want the same team", again, err)
	}
	if err := s.DeclineInvite(ctx, inv.ID, hwBob); !errors.Is(err, ErrNotFound) {
		t.Fatalf("declining an accepted invite: err = %v, want ErrNotFound", err)
	}
	full, err := s.GetForUser(ctx, hwAlice)
	if err != nil || len(full.Members)+len(full.Invites) != TeamMaxSize {
		t.Fatalf("Alpha = %+v, %v; want full", full, err)
	}
	if _, err := s.Invite(ctx, alpha.ID, hwAlice, hwAdmin); !errors.Is(err, ErrTeamFull) {
		t.Fatalf("re-inviting: err = %v", err)
	}
	if err := s.CancelInvite(ctx, alpha.ID, full.Invites[0].ID); err != nil {
		t.Fatal(err)
	}

	if err := s.Rename(ctx, alpha.ID, "alpha 2"); !errors.Is(err, ErrTeamNameTaken) {
		t.Fatalf("renaming onto a taken name: err = %v", err)
	}
	if found, err := s.List(ctx, "bob@"); err != nil || len(found) != 1 || found[0].ID != alpha.ID {
		t.Fatalf("List by member email = %+v, %v; want Alpha", found, err)
	}

	for _, id := range []string{hwAlice, hwBob, hwCarol} {
		if _, err := s.RemoveMember(ctx, alpha.ID, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Get(ctx, alpha.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("team left empty: err = %v, want ErrNotFound", err)
	}
}

// Deleting the last member's account takes the team with it, rather than
// leaving an empty team holding its name and live invites, and hands back its
// photo for storage cleanup.
func TestIntegrationTeamGoesWithLastAccount(t *testing.T) {
	s := seedTeamsIntegration(t)
	ctx := context.Background()

	solo, err := s.Create(ctx, hwAlice, "Solo")
	if err != nil {
		t.Fatal(err)
	}
	photo := "team-photos/solo.webp"
	if _, err := s.SetPhoto(ctx, solo.ID, &photo); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Invite(ctx, solo.ID, hwAlice, hwCarol); err != nil {
		t.Fatal(err)
	}

	paths, err := (&UsersStore{db: s.db}).Delete(ctx, hwAlice)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(paths.Photos, photo) {
		t.Fatalf("photos to delete = %v, want the team's", paths.Photos)
	}
	if _, err := s.Get(ctx, solo.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("team after its last account went: err = %v, want ErrNotFound", err)
	}
	if invites, err := s.ListInvitesFor(ctx, hwCarol); err != nil || len(invites) != 0 {
		t.Fatalf("Carol's invites = %+v, %v; want none", invites, err)
	}
}

// A team with three members and an invite out is full: a fifth person can't
// even be invited.
func TestIntegrationTeamCap(t *testing.T) {
	s := seedTeamsIntegration(t)
	ctx := context.Background()

	id := seedTeam(t, s.db, "Full", hwAlice, hwBob, hwCarol)
	if _, err := s.Invite(ctx, id, hwAlice, hwAdmin); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO users (id, supertokens_user_id, email, role)
		VALUES ('55555555-5555-5555-5555-555555555555', 'st-5', 'dan@example.com', 'hacker')`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Invite(ctx, id, hwAlice, "55555555-5555-5555-5555-555555555555"); !errors.Is(err, ErrTeamFull) {
		t.Fatalf("inviting a fifth: err = %v, want ErrTeamFull", err)
	}
}
