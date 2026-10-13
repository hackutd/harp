package store

import (
	"context"
	"testing"
)

const (
	dirAlice = "11111111-1111-1111-1111-111111111111"
	dirBob   = "22222222-2222-2222-2222-222222222222"
	dirCarol = "33333333-3333-3333-3333-333333333333"
)

// seedDirectoryIntegration builds on seedIntegration: Alice has a released
// acceptance and a confirmed RSVP, Carol is a promoted walk-in, and Bob is
// accepted but hasn't RSVPed, so he's not in the directory.
func seedDirectoryIntegration(t *testing.T) *DirectoryStore {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	for _, s := range []string{
		`TRUNCATE directory_profiles, directory_connections`,
		`UPDATE applications SET released_status = 'accepted',
			rsvp_responses = '{"discord_username":"alice.dev"}' WHERE user_id = '` + dirAlice + `'`,
		`UPDATE applications SET status = 'accepted', released_status = 'accepted' WHERE user_id = '` + dirBob + `'`,
	} {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}
	return &DirectoryStore{db: db}
}

func TestIntegrationDirectory(t *testing.T) {
	s := seedDirectoryIntegration(t)
	ctx := context.Background()

	for id, want := range map[string]bool{dirAlice: true, dirBob: false, dirCarol: true} {
		st, err := s.GetStatus(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if st.Member != want {
			t.Errorf("GetStatus(%s).Member = %v, want %v", id, st.Member, want)
		}
	}

	// Before anyone saves a card, Alice only sees herself.
	members, err := s.ListMembers(ctx, dirAlice, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(members) != 1 || members[0].UserID != dirAlice {
		t.Fatalf("ListMembers before cards = %+v, want only Alice herself", members)
	}

	// Free text with commas must round-trip; Carol is a walk-in, so she sets her own Discord.
	name, walkInDiscord, wanted := "Carol", "carol.walks", 2
	if err := s.UpsertProfile(ctx, dirCarol, &DirectoryProfile{
		DisplayName:     &name,
		TeammatesWanted: &wanted,
		Skills:          []string{"C, C++", "Go"},
		Contacts:        []DirectoryContact{{Type: "phone", Value: "555-0100"}},
	}, &walkInDiscord); err != nil {
		t.Fatal(err)
	}
	aliceName := "Alice"
	if err := s.UpsertProfile(ctx, dirAlice, &DirectoryProfile{DisplayName: &aliceName}, nil); err != nil {
		t.Fatal(err)
	}
	if members, _ := s.ListMembers(ctx, dirAlice, false); len(members) != 2 {
		t.Fatalf("ListMembers after cards = %d members, want Alice and Carol", len(members))
	}

	carol, err := s.GetMember(ctx, dirAlice, dirCarol)
	if err != nil {
		t.Fatal(err)
	}
	if len(carol.Skills) != 2 || carol.Skills[0] != "C, C++" {
		t.Errorf("skills = %q", carol.Skills)
	}
	if carol.TeammatesWanted == nil || *carol.TeammatesWanted != 2 {
		t.Errorf("teammates_wanted = %v", carol.TeammatesWanted)
	}
	if carol.Discord != nil || len(carol.Contacts) != 0 {
		t.Errorf("contacts leaked before connecting: discord=%v contacts=%v", carol.Discord, carol.Contacts)
	}

	// Alice asks; Carol declines; Alice still sees it pending, Carol sees nothing.
	if out, err := s.Connect(ctx, dirAlice, dirCarol, nil, 50); err != nil || out != ConnectCreated {
		t.Fatalf("Connect = %v, %v", out, err)
	}
	carol, _ = s.GetMember(ctx, dirAlice, dirCarol)
	if carol.Connection == nil || !carol.Connection.Outgoing {
		t.Fatalf("Alice's view of the request: %+v", carol.Connection)
	}
	if _, err := s.RespondToConnection(ctx, carol.Connection.ID, dirCarol, false); err != nil {
		t.Fatal(err)
	}
	carol, _ = s.GetMember(ctx, dirAlice, dirCarol)
	if carol.Connection == nil || carol.Connection.Status != ConnectionPending {
		t.Errorf("declined should read as pending to the requester, got %+v", carol.Connection)
	}
	alice, _ := s.GetMember(ctx, dirCarol, dirAlice)
	if alice.Connection != nil {
		t.Errorf("declined should vanish for the addressee, got %+v", alice.Connection)
	}
	if out, _ := s.Connect(ctx, dirAlice, dirCarol, nil, 50); out != ConnectUnchanged {
		t.Errorf("re-asking a declined request = %v, want unchanged", out)
	}

	// Carol changes her mind by asking back: they connect and both reveal.
	if out, err := s.Connect(ctx, dirCarol, dirAlice, nil, 50); err != nil || out != ConnectAccepted {
		t.Fatalf("Connect back = %v, %v", out, err)
	}
	carol, _ = s.GetMember(ctx, dirAlice, dirCarol)
	if carol.Discord == nil || *carol.Discord != "carol.walks" || len(carol.Contacts) != 1 {
		t.Errorf("after connecting: discord=%v contacts=%v", carol.Discord, carol.Contacts)
	}
	alice, _ = s.GetMember(ctx, dirCarol, dirAlice)
	if alice.Discord == nil || *alice.Discord != "alice.dev" {
		t.Errorf("RSVP Discord should win: %v", alice.Discord)
	}

	if err := s.DeleteConnection(ctx, carol.Connection.ID, dirAlice); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Connect(ctx, dirAlice, dirCarol, nil, 0); err != ErrDirectoryRequestLimit {
		t.Errorf("Connect over the cap = %v, want ErrDirectoryRequestLimit", err)
	}

	if err := s.SetHidden(ctx, dirCarol, true); err != nil {
		t.Fatal(err)
	}
	if members, _ := s.ListMembers(ctx, dirAlice, false); len(members) != 1 {
		t.Errorf("hidden member still listed: %d", len(members))
	}
	if members, _ := s.ListMembers(ctx, dirAlice, true); len(members) != 2 {
		t.Errorf("admin view should include hidden: %d", len(members))
	}

	// Alice hides herself: others stop seeing her, she still sees her own card.
	if err := s.SetHiddenBySelf(ctx, dirAlice, true); err != nil {
		t.Fatal(err)
	}
	// Saving the rest of the card must not unhide her.
	if err := s.UpsertProfile(ctx, dirAlice, &DirectoryProfile{DisplayName: &aliceName}, nil); err != nil {
		t.Fatal(err)
	}
	if members, _ := s.ListMembers(ctx, dirCarol, false); len(members) != 1 || members[0].UserID != dirCarol {
		t.Errorf("self-hidden Alice still listed for Carol: %d members", len(members))
	}
	if members, _ := s.ListMembers(ctx, dirAlice, false); len(members) != 1 || !members[0].HiddenBySelf {
		t.Errorf("Alice should still see her own hidden card: %+v", members)
	}

	self, err := s.GetSelf(ctx, dirCarol)
	if err != nil || self.DiscordLocked || !self.Hidden {
		t.Errorf("GetSelf(Carol) = %+v, %v", self, err)
	}
	if err := s.MarkWelcomed(ctx, dirAlice); err != nil {
		t.Fatal(err)
	}
	if st, _ := s.GetStatus(ctx, dirAlice); !st.Welcomed {
		t.Error("MarkWelcomed didn't stick")
	}
}
