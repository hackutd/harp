package store

import (
	"context"
	"slices"
	"strings"
	"testing"
)

const (
	dirAlice = "11111111-1111-1111-1111-111111111111"
	dirBob   = "22222222-2222-2222-2222-222222222222"
	dirCarol = "33333333-3333-3333-3333-333333333333"
	dirAdmin = "44444444-4444-4444-4444-444444444444"
	dirRae   = "55555555-5555-5555-5555-555555555555"
	dirAcme  = "eeeeeeee-0000-0000-0000-000000000001"
)

// seedDirectoryIntegration builds on seedIntegration: Alice has a released
// acceptance and a confirmed RSVP, Carol is a promoted walk-in, and Bob is
// accepted but hasn't RSVPed, so he's not in the directory. Rae is a sponsor
// at Acme.
func seedDirectoryIntegration(t *testing.T) *DirectoryStore {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	for _, s := range []string{
		`TRUNCATE directory_profiles, directory_memberships, directory_connections`,
		`DELETE FROM sponsors WHERE id = '` + dirAcme + `'`,
		`INSERT INTO sponsors (id, name, tier) VALUES ('` + dirAcme + `', 'Acme', 'Gold')`,
		`INSERT INTO users (id, supertokens_user_id, email, role) VALUES ('` + dirRae + `', 'st-r', 'rae@acme.com', 'sponsor')`,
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

// listDirectory lists the first page as viewerID sees it.
func listDirectory(t *testing.T, s *DirectoryStore, viewerID string, includeHidden bool, f DirectoryFilter) []DirectoryMember {
	t.Helper()
	if f.Limit == 0 {
		f.Limit = 40
	}
	members, _, err := s.ListMembers(context.Background(), viewerID, includeHidden, f)
	if err != nil {
		t.Fatal(err)
	}
	return members
}

func ids(members []DirectoryMember) []string {
	out := make([]string, len(members))
	for i, m := range members {
		out[i] = m.UserID
	}
	return out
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

	// Before anyone saves a card, nobody is listed, but Alice still has her own.
	members := listDirectory(t, s, dirAlice, false, DirectoryFilter{})
	if len(members) != 0 {
		t.Fatalf("ListMembers before cards = %+v, want nobody", members)
	}
	if _, err := s.GetMember(ctx, dirAlice, dirAlice); err != nil {
		t.Fatalf("Alice's own card before saving: %v", err)
	}

	// Free text with commas must round-trip; Carol is a walk-in, so she sets her own Discord.
	name, walkInDiscord, wanted := "Carol", "carol.walks", 2
	if err := s.UpsertProfile(ctx, dirCarol, &DirectoryProfile{
		DisplayName:     &name,
		TeammatesWanted: &wanted,
		Skills:          []string{"C, C++", "Go"},
		Contacts:        []DirectoryContact{{Type: "phone", Value: "555-0100"}},
	}, &walkInDiscord, nil); err != nil {
		t.Fatal(err)
	}
	aliceName := "Alice"
	if err := s.UpsertProfile(ctx, dirAlice, &DirectoryProfile{DisplayName: &aliceName}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if members := listDirectory(t, s, dirAlice, false, DirectoryFilter{}); len(members) != 1 || members[0].UserID != dirCarol {
		t.Fatalf("ListMembers after cards = %+v, want Carol, leaving out Alice herself", members)
	}
	if sum, err := s.Summarize(ctx, dirAlice); err != nil || sum.Listed != 2 {
		t.Fatalf("Summarize = %+v, %v, want Alice and Carol listed", sum, err)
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
	if members := listDirectory(t, s, dirAlice, false, DirectoryFilter{}); len(members) != 0 {
		t.Errorf("hidden member still listed: %d", len(members))
	}
	if members := listDirectory(t, s, dirAlice, true, DirectoryFilter{}); len(members) != 1 {
		t.Errorf("admin view should include hidden: %d", len(members))
	}

	// Alice hides herself: others stop seeing her, she still sees her own card.
	if err := s.SetHiddenBySelf(ctx, dirAlice, true); err != nil {
		t.Fatal(err)
	}
	// Saving the rest of the card must not unhide her.
	if err := s.UpsertProfile(ctx, dirAlice, &DirectoryProfile{DisplayName: &aliceName}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if members := listDirectory(t, s, dirCarol, false, DirectoryFilter{}); len(members) != 0 {
		t.Errorf("self-hidden Alice still listed for Carol: %d members", len(members))
	}
	if me, err := s.GetMember(ctx, dirAlice, dirAlice); err != nil || !me.HiddenBySelf {
		t.Errorf("Alice should still see her own hidden card: %+v, %v", me, err)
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

func TestIntegrationDirectoryOrganizersAndSponsors(t *testing.T) {
	s := seedDirectoryIntegration(t)
	ctx := context.Background()

	// Neither has an application, which must not break the editor state.
	for _, id := range []string{dirAdmin, dirRae} {
		if self, err := s.GetSelf(ctx, id); err != nil || self.DiscordLocked {
			t.Errorf("GetSelf(%s) = %+v, %v", id, self, err)
		}
	}
	// A sponsor sees their own card before the first save records a company.
	if rae, err := s.GetMember(ctx, dirRae, dirRae); err != nil || rae.Role != DirectoryRoleSponsor || rae.Company != nil {
		t.Fatalf("Rae's own card before saving = %+v, %v", rae, err)
	}

	adminName, raeName, title, acme := "Sam", "Rae", "Recruiter", dirAcme
	if err := s.UpsertProfile(ctx, dirAdmin, &DirectoryProfile{DisplayName: &adminName}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertProfile(ctx, dirRae, &DirectoryProfile{DisplayName: &raeName, Title: &title}, nil, &acme); err != nil {
		t.Fatal(err)
	}
	// A later save without a company keeps the recorded one.
	if err := s.UpsertProfile(ctx, dirRae, &DirectoryProfile{DisplayName: &raeName, Title: &title}, nil, nil); err != nil {
		t.Fatal(err)
	}

	roles := map[string]DirectoryMember{}
	for _, m := range listDirectory(t, s, dirAlice, false, DirectoryFilter{}) {
		roles[m.UserID] = m
	}
	if alice, err := s.GetMember(ctx, dirAlice, dirAlice); err == nil {
		roles[dirAlice] = *alice
	}
	if m := roles[dirAdmin]; m.Role != DirectoryRoleOrganizer {
		t.Errorf("admin listed as %+v, want an organizer", m)
	}
	if m := roles[dirRae]; m.Role != DirectoryRoleSponsor || m.Company == nil || *m.Company != "Acme" || *m.Title != "Recruiter" {
		t.Errorf("sponsor listed as %+v, want Acme recruiter", m)
	}
	if m := roles[dirAlice]; m.Role != DirectoryRoleHacker {
		t.Errorf("Alice listed as %+v, want a hacker", m)
	}

	// Organizers and sponsors connect like anyone else.
	if out, err := s.Connect(ctx, dirRae, dirAdmin, nil, 50); err != nil || out != ConnectCreated {
		t.Fatalf("Connect sponsor -> organizer = %v, %v", out, err)
	}
	if st, _ := s.GetStatus(ctx, dirAdmin); st.PendingRequests != 1 {
		t.Errorf("organizer pending requests = %d, want 1", st.PendingRequests)
	}
}

func TestIntegrationDirectoryFilters(t *testing.T) {
	s := seedDirectoryIntegration(t)
	ctx := context.Background()

	carol, alice, sam, rae, acme := "Carol", "Alice", "Sam", "Rae", dirAcme
	pace, wanted := PaceNoSleep, 2
	for _, save := range []struct {
		id      string
		p       DirectoryProfile
		sponsor *string
	}{
		{dirCarol, DirectoryProfile{DisplayName: &carol, Skills: []string{"Rust"}, Interests: []string{"AI/ML"}, Pace: &pace, TeammatesWanted: &wanted}, nil},
		{dirAlice, DirectoryProfile{DisplayName: &alice}, nil},
		{dirAdmin, DirectoryProfile{DisplayName: &sam}, nil},
		{dirRae, DirectoryProfile{DisplayName: &rae}, &acme},
	} {
		if err := s.UpsertProfile(ctx, save.id, &save.p, nil, save.sponsor); err != nil {
			t.Fatal(err)
		}
	}

	sum, err := s.Summarize(ctx, dirAlice)
	if err != nil || sum.Listed != 4 || len(sum.Companies) != 1 || sum.Companies[0] != "Acme" {
		t.Fatalf("Summarize = %+v, %v", sum, err)
	}

	for name, tc := range map[string]struct {
		f    DirectoryFilter
		want []string
	}{
		"search skills":       {DirectoryFilter{Query: "rust"}, []string{dirCarol}},
		"search company":      {DirectoryFilter{Query: "acme"}, []string{dirRae}},
		"search is literal":   {DirectoryFilter{Query: "%"}, []string{}},
		"organizers":          {DirectoryFilter{Roles: []string{"organizer"}}, []string{dirAdmin}},
		"company":             {DirectoryFilter{Companies: []string{"Acme"}}, []string{dirRae}},
		"interest":            {DirectoryFilter{Interests: []string{"AI/ML", "Web"}}, []string{dirCarol}},
		"pace":                {DirectoryFilter{Paces: []string{"no_sleep"}}, []string{dirCarol}},
		"teammates":           {DirectoryFilter{Teammates: []int{2}}, []string{dirCarol}},
		"teammates unmatched": {DirectoryFilter{Teammates: []int{0}}, []string{}},
	} {
		got := ids(listDirectory(t, s, dirAlice, false, tc.f))
		if strings.Join(got, ",") != strings.Join(tc.want, ",") {
			t.Errorf("%s: got %v, want %v", name, got, tc.want)
		}
	}

	// Paging keeps one seeded order, and the total covers every page.
	all := ids(listDirectory(t, s, dirAlice, false, DirectoryFilter{Seed: "x"}))
	if len(all) != 3 {
		t.Fatalf("everyone but Alice = %v", all)
	}
	var paged []string
	for offset := 0; offset < 3; offset += 2 {
		page, total, err := s.ListMembers(ctx, dirAlice, false, DirectoryFilter{Seed: "x", Limit: 2, Offset: offset})
		if err != nil || total != 3 {
			t.Fatalf("page at %d: total %d, %v", offset, total, err)
		}
		paged = append(paged, ids(page)...)
	}
	if strings.Join(paged, ",") != strings.Join(all, ",") {
		t.Errorf("pages %v don't add up to %v", paged, all)
	}

	// Requests waiting on Alice come before the ones she sent; connections are separate.
	if _, err := s.Connect(ctx, dirAlice, dirAdmin, nil, 50); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Connect(ctx, dirCarol, dirAlice, nil, 50); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Connect(ctx, dirRae, dirAlice, nil, 50); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Connect(ctx, dirAlice, dirRae, nil, 50); err != nil {
		t.Fatal(err)
	}
	requests := ids(listDirectory(t, s, dirAlice, false, DirectoryFilter{Tab: "requests"}))
	if len(requests) != 2 || requests[0] != dirCarol || requests[1] != dirAdmin {
		t.Errorf("requests = %v, want Carol's incoming then Alice's to Sam", requests)
	}
	if got := ids(listDirectory(t, s, dirAlice, false, DirectoryFilter{Tab: "connections"})); len(got) != 1 || got[0] != dirRae {
		t.Errorf("connections = %v, want Rae", got)
	}
	if got := ids(listDirectory(t, s, dirAlice, false, DirectoryFilter{Tab: "discover"})); len(got) != 2 || slices.Contains(got, dirRae) {
		t.Errorf("discover = %v, want everyone but Rae", got)
	}
}

func TestIntegrationDirectoryTeams(t *testing.T) {
	s := seedDirectoryIntegration(t)
	ctx := context.Background()

	// Alice's card is listed, Carol hid hers, and Bob has none.
	ally, cee := "Ally", "Cee"
	if err := s.UpsertProfile(ctx, dirAlice, &DirectoryProfile{DisplayName: &ally}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertProfile(ctx, dirCarol, &DirectoryProfile{DisplayName: &cee}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.SetHiddenBySelf(ctx, dirCarol, true); err != nil {
		t.Fatal(err)
	}
	owls := seedTeam(t, s.db, "Night Owls", dirAlice, dirCarol, dirBob)
	zeta := seedTeam(t, s.db, "zeta", dirAdmin)

	names := func(includeHidden bool, q string) []string {
		t.Helper()
		teams, total, err := s.ListTeams(ctx, dirRae, includeHidden, q, 12, 0)
		if err != nil {
			t.Fatal(err)
		}
		if total != len(teams) {
			t.Errorf("ListTeams(%q) total = %d, want %d", q, total, len(teams))
		}
		out := []string{}
		for _, team := range teams {
			out = append(out, team.Name)
		}
		return out
	}
	for _, tc := range []struct {
		q             string
		includeHidden bool
		want          []string
	}{
		{"", false, []string{"Night Owls", "zeta"}},
		{"owls", false, []string{"Night Owls"}},
		{"ally", false, []string{"Night Owls"}},
		// A hidden card's name only finds its team for organizers.
		{"cee", false, []string{}},
		{"cee", true, []string{"Night Owls"}},
		// Bob has no card, so his application name isn't searched.
		{"bob", true, []string{}},
		{"%", false, []string{}},
	} {
		if got := names(tc.includeHidden, tc.q); !slices.Equal(got, tc.want) {
			t.Errorf("ListTeams(q=%q, hidden=%v) = %v, want %v", tc.q, tc.includeHidden, got, tc.want)
		}
	}

	// Your own team comes first.
	mine, _, err := s.ListTeams(ctx, dirAdmin, false, "", 12, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(mine) != 2 || mine[0].ID != zeta {
		t.Errorf("as zeta's member: %+v, want zeta first", mine)
	}

	// An unanswered invite fills the fourth spot: Night Owls is full and sorts last.
	if _, err := (&TeamsStore{db: s.db}).Invite(ctx, owls, dirAlice, dirRae); err != nil {
		t.Fatal(err)
	}
	teams, _, err := s.ListTeams(ctx, dirRae, false, "", 12, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(teams) != 2 || teams[0].ID != zeta || teams[1].ID != owls || !teams[1].Full || teams[1].Size != 3 || teams[0].Full {
		t.Errorf("after the invite: %+v", teams)
	}

	// Members come through the directory's own rules.
	members := listDirectory(t, s, dirRae, false, DirectoryFilter{TeamIDs: []string{owls, zeta}})
	if got := ids(members); !slices.Equal(got, []string{dirAlice}) {
		t.Errorf("visible team members = %v, want only Alice", got)
	} else if members[0].TeamID == nil || *members[0].TeamID != owls {
		t.Errorf("Alice's TeamID = %v, want %s", members[0].TeamID, owls)
	}
	got := ids(listDirectory(t, s, dirRae, true, DirectoryFilter{TeamIDs: []string{owls}}))
	slices.Sort(got)
	if !slices.Equal(got, []string{dirAlice, dirCarol}) {
		t.Errorf("organizer's team members = %v, want Alice and Carol", got)
	}
}
