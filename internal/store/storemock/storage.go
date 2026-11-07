// Package storemock holds testify mocks of the store interfaces for handler
// tests. mock_store.go is generated and gitignored: run `task gen-mocks`
// after cloning and after changing an interface in internal/store/storage.go.
package storemock

import "github.com/hackutd/harp/internal/store"

// New returns a store.Storage backed entirely by the generated mocks.
func New() store.Storage {
	return store.Storage{
		Users:                  &MockUsersStore{},
		Application:            &MockApplicationStore{},
		Settings:               &MockSettingsStore{},
		Hackathon:              &MockHackathonStore{},
		ApplicationReviews:     &MockApplicationReviewsStore{},
		Scans:                  &MockScansStore{},
		Schedule:               &MockScheduleStore{},
		ScheduleTags:           &MockScheduleTagsStore{},
		Sponsors:               &MockSponsorsStore{},
		SponsorAccess:          &MockSponsorAccessStore{},
		SponsorTeam:            &MockSponsorTeamStore{},
		FAQs:                   &MockFAQsStore{},
		HackerLinks:            &MockHackerLinksStore{},
		ChatFacts:              &MockChatFactsStore{},
		ChatBlocks:             &MockChatBlocksStore{},
		ChatStarters:           &MockChatStartersStore{},
		PushSubscriptions:      &MockPushSubscriptionsStore{},
		ScheduledNotifications: &MockScheduledNotificationsStore{},
		WalkIns:                &MockWalkInsStore{},
		Referrals:              &MockReferralsStore{},
		DecisionReleases:       &MockDecisionReleasesStore{},
		Directory:              &MockDirectoryStore{},
		UserNotifications:      &MockUserNotificationsStore{},
		EmailTemplates:         &MockEmailTemplatesStore{},
		EmailSends:             &MockEmailSendsStore{},
		Hardware:               &MockHardwareStore{},
		Prints:                 &MockPrintsStore{},
		Teams:                  &MockTeamsStore{},
		Codes:                  &MockCodesStore{},
		Jury:                   &MockJuryStore{},
	}
}
