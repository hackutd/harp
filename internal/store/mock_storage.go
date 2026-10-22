package store

// NewMockStore returns a Storage backed entirely by the generated mocks in
// mock_store.go. Regenerate those with `task gen-mocks`.
func NewMockStore() Storage {
	return Storage{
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
		Tracks:                 &MockTracksStore{},
		HackerLinks:            &MockHackerLinksStore{},
		PushSubscriptions:      &MockPushSubscriptionsStore{},
		ScheduledNotifications: &MockScheduledNotificationsStore{},
		WalkIns:                &MockWalkInsStore{},
		Referrals:              &MockReferralsStore{},
		DecisionReleases:       &MockDecisionReleasesStore{},
		Directory:              &MockDirectoryStore{},
		UserNotifications:      &MockUserNotificationsStore{},
		EmailTemplates:         &MockEmailTemplatesStore{},
		EmailSends:             &MockEmailSendsStore{},
	}
}
