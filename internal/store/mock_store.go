package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/stretchr/testify/mock"
)

// mock implementation of the Users interface
type MockUsersStore struct {
	mock.Mock
}

func (m *MockUsersStore) GetBySuperTokensID(ctx context.Context, supertokensUserID string) (*User, error) {
	args := m.Called(supertokensUserID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*User), args.Error(1)
}

func (m *MockUsersStore) GetByID(ctx context.Context, id string) (*User, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*User), args.Error(1)
}

func (m *MockUsersStore) GetByEmail(ctx context.Context, email string) (*User, error) {
	args := m.Called(email)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*User), args.Error(1)
}

func (m *MockUsersStore) Create(ctx context.Context, user *User) error {
	args := m.Called(user)
	return args.Error(0)
}

func (m *MockUsersStore) UpdateProfilePicture(ctx context.Context, supertokensUserID string, pictureURL *string) error {
	args := m.Called(supertokensUserID, pictureURL)
	return args.Error(0)
}

func (m *MockUsersStore) UpdateTheme(ctx context.Context, userID string, theme Theme) error {
	args := m.Called(userID, theme)
	return args.Error(0)
}

func (m *MockUsersStore) MarkNotificationsSeen(ctx context.Context, userID string) error {
	args := m.Called(userID)
	return args.Error(0)
}

func (m *MockUsersStore) SetPhoto(ctx context.Context, userID string, photoPath *string) (*string, error) {
	args := m.Called(userID, photoPath)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*string), args.Error(1)
}

func (m *MockUsersStore) UpdateSuperTokensID(ctx context.Context, userID string, supertokensUserID string) (*User, error) {
	args := m.Called(userID, supertokensUserID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*User), args.Error(1)
}

func (m *MockUsersStore) Search(ctx context.Context, query string, limit int, offset int) (*UserSearchResult, error) {
	args := m.Called(query, limit, offset)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*UserSearchResult), args.Error(1)
}

func (m *MockUsersStore) ListByEmailOrDomain(ctx context.Context, email, domain string, limit int) (*UserSearchResult, error) {
	args := m.Called(email, domain, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*UserSearchResult), args.Error(1)
}

func (m *MockUsersStore) UpdateRole(ctx context.Context, userID string, role UserRole) (*User, error) {
	args := m.Called(userID, role)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*User), args.Error(1)
}

func (m *MockUsersStore) Delete(ctx context.Context, userID string) (*DeletedUserPaths, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DeletedUserPaths), args.Error(1)
}

func (m *MockUsersStore) GetByRole(ctx context.Context, role UserRole) ([]User, error) {
	args := m.Called(role)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]User), args.Error(1)
}

func (m *MockUsersStore) ListUsers(ctx context.Context, filters UserListFilters, cursor *UserCursor, direction PaginationDirection, limit int) (*UserListResult, error) {
	args := m.Called(filters, cursor, direction, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*UserListResult), args.Error(1)
}

// mock implementation of the Application interface
type MockApplicationStore struct {
	mock.Mock
}

func (m *MockApplicationStore) GetByUserID(ctx context.Context, userID string) (*Application, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Application), args.Error(1)
}

func (m *MockApplicationStore) GetByID(ctx context.Context, id string) (*Application, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Application), args.Error(1)
}

func (m *MockApplicationStore) Create(ctx context.Context, app *Application) error {
	args := m.Called(app)
	return args.Error(0)
}

func (m *MockApplicationStore) Update(ctx context.Context, app *Application) error {
	args := m.Called(app)
	return args.Error(0)
}

func (m *MockApplicationStore) Submit(ctx context.Context, app *Application, travelOptInFieldID string) error {
	args := m.Called(app, travelOptInFieldID)
	return args.Error(0)
}

func (m *MockApplicationStore) SubmitRSVP(ctx context.Context, app *Application) error {
	args := m.Called(app)
	return args.Error(0)
}

func (m *MockApplicationStore) SubmitTravelRSVP(ctx context.Context, app *Application) error {
	args := m.Called(app)
	return args.Error(0)
}

func (m *MockApplicationStore) List(ctx context.Context, filters ApplicationListFilters, cursor *ApplicationCursor, direction PaginationDirection, limit int) (*ApplicationListResult, error) {
	args := m.Called(filters, cursor, direction, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ApplicationListResult), args.Error(1)
}

func (m *MockApplicationStore) ListForSponsor(ctx context.Context, q SponsorApplicantQuery, cursor *ApplicationCursor, direction PaginationDirection, limit int) (*SponsorApplicantListResult, error) {
	args := m.Called(q, cursor, direction, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*SponsorApplicantListResult), args.Error(1)
}

func (m *MockApplicationStore) ListAllForSponsor(ctx context.Context, q SponsorApplicantQuery, max int) ([]SponsorApplicant, error) {
	args := m.Called(q, max)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]SponsorApplicant), args.Error(1)
}

func (m *MockApplicationStore) ListResumesForSponsor(ctx context.Context, q SponsorApplicantQuery, offset, limit int) ([]SponsorApplicant, error) {
	args := m.Called(q, offset, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]SponsorApplicant), args.Error(1)
}

func (m *MockApplicationStore) GetForSponsor(ctx context.Context, id string, consentField string, sponsorID string) (*SponsorApplicant, error) {
	args := m.Called(id, consentField, sponsorID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*SponsorApplicant), args.Error(1)
}

func (m *MockApplicationStore) StatsForSponsor(ctx context.Context, consentField string, sponsorID string) (*SponsorApplicantStats, error) {
	args := m.Called(consentField, sponsorID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*SponsorApplicantStats), args.Error(1)
}

func (m *MockApplicationStore) GetStats(ctx context.Context) (*ApplicationStats, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ApplicationStats), args.Error(1)
}

func (m *MockApplicationStore) GetTimeline(ctx context.Context, tz string) ([]ApplicationTimelinePoint, error) {
	args := m.Called(tz)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationTimelinePoint), args.Error(1)
}

func (m *MockApplicationStore) GetEventTimeline(ctx context.Context, tz string) ([]EventTimelinePoint, error) {
	args := m.Called(tz)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EventTimelinePoint), args.Error(1)
}

func (m *MockApplicationStore) CountSubmittedByStatus(ctx context.Context, before time.Time) (map[ApplicationStatus]int, error) {
	args := m.Called(before)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(map[ApplicationStatus]int), args.Error(1)
}

func (m *MockApplicationStore) SetStatus(ctx context.Context, id string, status ApplicationStatus) (*Application, error) {
	args := m.Called(id, status)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Application), args.Error(1)
}

func (m *MockApplicationStore) SetTravelStatus(ctx context.Context, id string, status TravelStatus, approvedAmountCents *int64) (*Application, error) {
	args := m.Called(id, status, approvedAmountCents)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Application), args.Error(1)
}

func (m *MockApplicationStore) GetFormOperationsStats(ctx context.Context) (*FormOperationsStats, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*FormOperationsStats), args.Error(1)
}

func (m *MockApplicationStore) ResetRSVP(ctx context.Context, id string) (*Application, []string, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, nil, args.Error(2)
	}
	receipts, _ := args.Get(1).([]string)
	return args.Get(0).(*Application), receipts, args.Error(2)
}

func (m *MockApplicationStore) ResetTravelRSVP(ctx context.Context, id string) (*Application, []string, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, nil, args.Error(2)
	}
	receipts, _ := args.Get(1).([]string)
	return args.Get(0).(*Application), receipts, args.Error(2)
}

func (m *MockApplicationStore) GetCheckInEligibility(ctx context.Context, userID string) (*CheckInEligibility, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*CheckInEligibility), args.Error(1)
}

func (m *MockApplicationStore) GetDecisionEmailRecipients(ctx context.Context, statuses []ApplicationStatus, kind DecisionEmailKind, onlyUnsent bool, releaseID string) ([]DecisionEmailRecipient, error) {
	args := m.Called(statuses, kind, onlyUnsent, releaseID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]DecisionEmailRecipient), args.Error(1)
}

func (m *MockApplicationStore) SetDecisionEmailSent(ctx context.Context, applicationIDs []string, kind DecisionEmailKind, sent bool) error {
	args := m.Called(applicationIDs, kind, sent)
	return args.Error(0)
}

func (m *MockApplicationStore) GetDecisionEmailStats(ctx context.Context) (*DecisionEmailStats, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DecisionEmailStats), args.Error(1)
}

func (m *MockApplicationStore) SetMealGroup(ctx context.Context, id string, mealGroup string) (*string, error) {
	args := m.Called(id, mealGroup)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*string), args.Error(1)
}

func (m *MockApplicationStore) GetMealGroupByUserID(ctx context.Context, userID string) (*string, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*string), args.Error(1)
}

// mock implementation of the Settings interface
type MockSettingsStore struct {
	mock.Mock
}

func (m *MockSettingsStore) GetMany(ctx context.Context, keys ...string) (map[string]json.RawMessage, error) {
	args := m.Called(keys)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(map[string]json.RawMessage), args.Error(1)
}

func (m *MockSettingsStore) GetApplicationSchema(ctx context.Context) ([]ApplicationSchemaField, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationSchemaField), args.Error(1)
}

func (m *MockSettingsStore) UpdateApplicationSchema(ctx context.Context, fields []ApplicationSchemaField) error {
	args := m.Called(fields)
	return args.Error(0)
}

func (m *MockSettingsStore) RestoreDefaultFormSchema(ctx context.Context, key string) error {
	args := m.Called(key)
	return args.Error(0)
}

func (m *MockSettingsStore) GetRSVPSchema(ctx context.Context) ([]ApplicationSchemaField, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationSchemaField), args.Error(1)
}

func (m *MockSettingsStore) UpdateRSVPSchema(ctx context.Context, fields []ApplicationSchemaField) error {
	args := m.Called(fields)
	return args.Error(0)
}

func (m *MockSettingsStore) GetRSVPEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetRSVPEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetTravelApplicationsEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetTravelApplicationsEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetCheckInRequiresRSVP(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetCheckInRequiresRSVP(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetTravelRSVPSchema(ctx context.Context) ([]ApplicationSchemaField, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationSchemaField), args.Error(1)
}

func (m *MockSettingsStore) UpdateTravelRSVPSchema(ctx context.Context, fields []ApplicationSchemaField) error {
	args := m.Called(fields)
	return args.Error(0)
}

func (m *MockSettingsStore) GetTravelRSVPEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetTravelRSVPEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetReviewsPerApplication(ctx context.Context) (int, error) {
	args := m.Called()
	return args.Int(0), args.Error(1)
}

func (m *MockSettingsStore) SetReviewsPerApplication(ctx context.Context, value int) error {
	args := m.Called(value)
	return args.Error(0)
}

func (m *MockSettingsStore) GetAllReviewAssignmentToggles(ctx context.Context) ([]ReviewAssignmentEntry, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ReviewAssignmentEntry), args.Error(1)
}

func (m *MockSettingsStore) GetReviewAssignmentToggle(ctx context.Context, superAdminID string) (bool, error) {
	args := m.Called(superAdminID)
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetReviewAssignmentToggle(ctx context.Context, superAdminID string, enabled bool) error {
	args := m.Called(superAdminID, enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetAdminScheduleEditEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetAdminScheduleEditEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetAdminSponsorEditEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetAdminSponsorEditEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetAdminFAQEditEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetAdminFAQEditEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetAdminTrackEditEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetAdminTrackEditEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) GetSponsorPortal(ctx context.Context) (SponsorPortalSettings, error) {
	args := m.Called()
	return args.Get(0).(SponsorPortalSettings), args.Error(1)
}

func (m *MockSettingsStore) SetSponsorPortal(ctx context.Context, settings SponsorPortalSettings) error {
	args := m.Called(settings)
	return args.Error(0)
}

func (m *MockSettingsStore) GetHackathonDateRange(ctx context.Context) (HackathonDateRange, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return HackathonDateRange{}, args.Error(1)
	}
	return args.Get(0).(HackathonDateRange), args.Error(1)
}

func (m *MockSettingsStore) SetHackathonDateRange(ctx context.Context, dateRange HackathonDateRange) error {
	args := m.Called(dateRange)
	return args.Error(0)
}

func (m *MockSettingsStore) GetPointsName(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) GetPointsEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetPointsEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

func (m *MockSettingsStore) SetPointsName(ctx context.Context, name string) error {
	args := m.Called(name)
	return args.Error(0)
}

func (m *MockSettingsStore) GetHackathonName(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetHackathonName(ctx context.Context, name string) error {
	args := m.Called(name)
	return args.Error(0)
}

func (m *MockSettingsStore) GetContactEmail(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetContactEmail(ctx context.Context, email string) error {
	args := m.Called(email)
	return args.Error(0)
}

func (m *MockSettingsStore) GetPrivacyPolicyURL(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetPrivacyPolicyURL(ctx context.Context, url string) error {
	args := m.Called(url)
	return args.Error(0)
}

func (m *MockSettingsStore) GetTermsURL(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetTermsURL(ctx context.Context, url string) error {
	args := m.Called(url)
	return args.Error(0)
}

func (m *MockSettingsStore) GetFromEmail(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetFromEmail(ctx context.Context, email string) error {
	args := m.Called(email)
	return args.Error(0)
}

func (m *MockSettingsStore) GetFromName(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetFromName(ctx context.Context, name string) error {
	args := m.Called(name)
	return args.Error(0)
}

func (m *MockSettingsStore) GetApplicationDueDate(ctx context.Context) (string, error) {
	args := m.Called()
	return args.String(0), args.Error(1)
}

func (m *MockSettingsStore) SetApplicationDueDate(ctx context.Context, date string) error {
	args := m.Called(date)
	return args.Error(0)
}

func (m *MockSettingsStore) GetPriorityDeadline(ctx context.Context) (*time.Time, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*time.Time), args.Error(1)
}

func (m *MockSettingsStore) SetPriorityDeadline(ctx context.Context, deadline *time.Time) error {
	args := m.Called(deadline)
	return args.Error(0)
}

func (m *MockSettingsStore) GetScanTypes(ctx context.Context) ([]ScanType, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScanType), args.Error(1)
}

func (m *MockSettingsStore) UpdateScanTypes(ctx context.Context, scanTypes []ScanType) error {
	args := m.Called(scanTypes)
	return args.Error(0)
}

func (m *MockSettingsStore) GetScanStats(ctx context.Context) (map[string]int, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(map[string]int), args.Error(1)
}

func (m *MockSettingsStore) GetMealGroups(ctx context.Context) ([]string, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]string), args.Error(1)
}

func (m *MockSettingsStore) SetMealGroups(ctx context.Context, groups []string) error {
	args := m.Called(groups)
	return args.Error(0)
}

func (m *MockSettingsStore) GetSponsorTierOrder(ctx context.Context) ([]string, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]string), args.Error(1)
}

func (m *MockSettingsStore) SetSponsorTierOrder(ctx context.Context, tiers []string) error {
	args := m.Called(tiers)
	return args.Error(0)
}

func (m *MockSettingsStore) GetMealGroupStats(ctx context.Context) (map[string]int, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(map[string]int), args.Error(1)
}

func (m *MockSettingsStore) GetApplicationsEnabled(ctx context.Context) (bool, error) {
	args := m.Called()
	return args.Bool(0), args.Error(1)
}

func (m *MockSettingsStore) SetApplicationsEnabled(ctx context.Context, enabled bool) error {
	args := m.Called(enabled)
	return args.Error(0)
}

// MockHackathonStore is a mock implementation of the Hackathon interface
type MockHackathonStore struct {
	mock.Mock
}

func (m *MockHackathonStore) Reset(ctx context.Context, opts ResetOptions) (*ResetPaths, error) {
	args := m.Called(opts)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ResetPaths), args.Error(1)
}

// MockApplicationReviewsStore is a mock implementation of the ApplicationReviews interface
type MockApplicationReviewsStore struct {
	mock.Mock
}

func (m *MockApplicationReviewsStore) SubmitVote(ctx context.Context, reviewID string, adminID string, vote ReviewVote, travelVote *bool, notes *string) (*ApplicationReview, error) {
	args := m.Called(reviewID, adminID, vote, travelVote, notes)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ApplicationReview), args.Error(1)
}

func (m *MockApplicationReviewsStore) GetTravelStatusByReviewID(ctx context.Context, reviewID string, adminID string) (TravelStatus, error) {
	args := m.Called(reviewID, adminID)
	return args.Get(0).(TravelStatus), args.Error(1)
}

func (m *MockApplicationReviewsStore) GetPendingByAdminID(ctx context.Context, adminID string) ([]ApplicationReviewWithDetails, error) {
	args := m.Called(adminID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationReviewWithDetails), args.Error(1)
}

func (m *MockApplicationReviewsStore) GetCompletedByAdminID(ctx context.Context, adminID string) ([]ApplicationReviewWithDetails, error) {
	args := m.Called(adminID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ApplicationReviewWithDetails), args.Error(1)
}

func (m *MockApplicationReviewsStore) GetNotesByApplicationID(ctx context.Context, applicationID string) ([]ReviewNote, error) {
	args := m.Called(applicationID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ReviewNote), args.Error(1)
}

func (m *MockApplicationReviewsStore) GetLeaderboard(ctx context.Context) ([]ReviewerStats, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ReviewerStats), args.Error(1)
}

func (m *MockApplicationReviewsStore) BatchAssign(ctx context.Context, reviewsPerApp int) (*BatchAssignmentResult, error) {
	args := m.Called(reviewsPerApp)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*BatchAssignmentResult), args.Error(1)
}

func (m *MockApplicationReviewsStore) ClaimForAdmin(ctx context.Context, adminID string, reviewsPerApp, limit int) (int, error) {
	args := m.Called(adminID, reviewsPerApp, limit)
	return args.Int(0), args.Error(1)
}

func (m *MockApplicationReviewsStore) UpdateAIAssessment(ctx context.Context, applicationID string, adminID string, patch AIAssessmentPatch) (*AIAssessment, error) {
	args := m.Called(applicationID, adminID, patch)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*AIAssessment), args.Error(1)
}

func (m *MockApplicationReviewsStore) CheckAssignment(ctx context.Context, applicationID string, adminID string) error {
	return m.Called(applicationID, adminID).Error(0)
}

// MockScansStore is a mock implementation of the Scans interface
type MockScansStore struct {
	mock.Mock
}

func (m *MockScansStore) Create(ctx context.Context, scan *Scan) error {
	args := m.Called(scan)
	return args.Error(0)
}

func (m *MockScansStore) CreatePurchase(ctx context.Context, scan *Scan) (int, error) {
	args := m.Called(scan)
	return args.Int(0), args.Error(1)
}

func (m *MockScansStore) GetByUserID(ctx context.Context, userID string) ([]Scan, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]Scan), args.Error(1)
}

func (m *MockScansStore) GetStats(ctx context.Context) ([]ScanStat, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScanStat), args.Error(1)
}

func (m *MockScansStore) HasCheckIn(ctx context.Context, userID string, checkInTypes []string) (bool, error) {
	args := m.Called(userID, checkInTypes)
	return args.Bool(0), args.Error(1)
}

func (m *MockScansStore) GetTotalPointsByUserID(ctx context.Context, userID string) (int, error) {
	args := m.Called(userID)
	return args.Int(0), args.Error(1)
}

func (m *MockScansStore) RebalanceStats(ctx context.Context) ([]ScanStat, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScanStat), args.Error(1)
}

// MockScheduleStore is a mock implementation of the Schedule interface
type MockScheduleStore struct {
	mock.Mock
}

func (m *MockScheduleStore) List(ctx context.Context) ([]ScheduleItem, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScheduleItem), args.Error(1)
}

func (m *MockScheduleStore) Create(ctx context.Context, item *ScheduleItem) error {
	args := m.Called(item)
	return args.Error(0)
}

func (m *MockScheduleStore) Update(ctx context.Context, item *ScheduleItem) error {
	args := m.Called(item)
	return args.Error(0)
}

func (m *MockScheduleStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

// MockScheduleTagsStore is a mock implementation of the ScheduleTags interface
type MockScheduleTagsStore struct {
	mock.Mock
}

func (m *MockScheduleTagsStore) List(ctx context.Context) ([]ScheduleTag, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScheduleTag), args.Error(1)
}

func (m *MockScheduleTagsStore) Create(ctx context.Context, tag *ScheduleTag) error {
	args := m.Called(tag)
	return args.Error(0)
}

func (m *MockScheduleTagsStore) Update(ctx context.Context, tag *ScheduleTag) error {
	args := m.Called(tag)
	return args.Error(0)
}

func (m *MockScheduleTagsStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

// MockSponsorsStore is a mock implementation of the Sponsors interface
type MockSponsorTeamStore struct {
	mock.Mock
}

func (m *MockSponsorTeamStore) ListNotes(ctx context.Context, sponsorID, applicationID string) ([]SponsorApplicantNote, error) {
	args := m.Called(sponsorID, applicationID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]SponsorApplicantNote), args.Error(1)
}

func (m *MockSponsorTeamStore) SaveNote(ctx context.Context, sponsorID, applicationID, authorID, notes string) error {
	args := m.Called(sponsorID, applicationID, authorID, notes)
	return args.Error(0)
}

func (m *MockSponsorTeamStore) SetStar(ctx context.Context, sponsorID, applicationID, userID string, starred bool) error {
	args := m.Called(sponsorID, applicationID, userID, starred)
	return args.Error(0)
}

func (m *MockSponsorTeamStore) SetViewed(ctx context.Context, sponsorID, applicationID, userID string, viewed bool) error {
	args := m.Called(sponsorID, applicationID, userID, viewed)
	return args.Error(0)
}

func (m *MockSponsorTeamStore) ListMembers(ctx context.Context, sponsorID string) ([]SponsorTeamMember, error) {
	args := m.Called(sponsorID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]SponsorTeamMember), args.Error(1)
}

type MockSponsorAccessStore struct {
	mock.Mock
}

func (m *MockSponsorAccessStore) List(ctx context.Context) ([]SponsorAccess, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]SponsorAccess), args.Error(1)
}

func (m *MockSponsorAccessStore) Create(ctx context.Context, access *SponsorAccess) error {
	args := m.Called(access)
	return args.Error(0)
}

func (m *MockSponsorAccessStore) Update(ctx context.Context, access *SponsorAccess) error {
	args := m.Called(access)
	return args.Error(0)
}

func (m *MockSponsorAccessStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

func (m *MockSponsorAccessStore) FindActive(ctx context.Context, email string) (*SponsorAccess, error) {
	args := m.Called(email)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*SponsorAccess), args.Error(1)
}

type MockSponsorsStore struct {
	mock.Mock
}

func (m *MockSponsorsStore) List(ctx context.Context) ([]Sponsor, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]Sponsor), args.Error(1)
}

func (m *MockSponsorsStore) Create(ctx context.Context, sponsor *Sponsor) error {
	args := m.Called(sponsor)
	return args.Error(0)
}

func (m *MockSponsorsStore) Update(ctx context.Context, sponsor *Sponsor) error {
	args := m.Called(sponsor)
	return args.Error(0)
}

func (m *MockSponsorsStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

func (m *MockSponsorsStore) RenameTier(ctx context.Context, from, to string) error {
	args := m.Called(from, to)
	return args.Error(0)
}

func (m *MockSponsorsStore) GetByID(ctx context.Context, id string) (*Sponsor, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Sponsor), args.Error(1)
}

func (m *MockSponsorsStore) UpdateLogo(ctx context.Context, id string, logoData string, logoContentType string) error {
	args := m.Called(id, logoData, logoContentType)
	return args.Error(0)
}

func (m *MockSponsorsStore) ShareBooth(ctx context.Context, sponsorID, userID string) error {
	args := m.Called(sponsorID, userID)
	return args.Error(0)
}

func (m *MockSponsorsStore) UnshareBooth(ctx context.Context, sponsorID, userID string) error {
	args := m.Called(sponsorID, userID)
	return args.Error(0)
}

func (m *MockSponsorsStore) HasSharedBooth(ctx context.Context, sponsorID, userID string) (bool, error) {
	args := m.Called(sponsorID, userID)
	return args.Bool(0), args.Error(1)
}

// MockFAQsStore is a mock implementation of the FAQs interface
type MockFAQsStore struct {
	mock.Mock
}

func (m *MockFAQsStore) List(ctx context.Context) ([]FAQ, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]FAQ), args.Error(1)
}

func (m *MockFAQsStore) Create(ctx context.Context, faq *FAQ) error {
	args := m.Called(faq)
	return args.Error(0)
}

func (m *MockFAQsStore) Update(ctx context.Context, faq *FAQ) error {
	args := m.Called(faq)
	return args.Error(0)
}

func (m *MockFAQsStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

// MockTracksStore is a mock implementation of the Tracks interface
type MockTracksStore struct {
	mock.Mock
}

func (m *MockTracksStore) List(ctx context.Context) ([]Track, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]Track), args.Error(1)
}

func (m *MockTracksStore) GetByID(ctx context.Context, id string) (*Track, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Track), args.Error(1)
}

func (m *MockTracksStore) Create(ctx context.Context, track *Track) error {
	args := m.Called(track)
	return args.Error(0)
}

func (m *MockTracksStore) Update(ctx context.Context, track *Track) error {
	args := m.Called(track)
	return args.Error(0)
}

func (m *MockTracksStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

func (m *MockTracksStore) UpdateLogo(ctx context.Context, id string, logoData string, logoContentType string) error {
	args := m.Called(id, logoData, logoContentType)
	return args.Error(0)
}

// MockHackerLinksStore is a mock implementation of the HackerLinks interface
type MockHackerLinksStore struct {
	mock.Mock
}

func (m *MockHackerLinksStore) List(ctx context.Context) ([]HackerLink, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]HackerLink), args.Error(1)
}

func (m *MockHackerLinksStore) Create(ctx context.Context, link *HackerLink) error {
	args := m.Called(link)
	return args.Error(0)
}

func (m *MockHackerLinksStore) Update(ctx context.Context, link *HackerLink) error {
	args := m.Called(link)
	return args.Error(0)
}

func (m *MockHackerLinksStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

// MockPushSubscriptionsStore is a mock implementation of the PushSubscriptions interface
type MockPushSubscriptionsStore struct {
	mock.Mock
}

func (m *MockPushSubscriptionsStore) Upsert(ctx context.Context, sub *PushSubscription) error {
	args := m.Called(sub)
	return args.Error(0)
}

func (m *MockPushSubscriptionsStore) DeleteByEndpoint(ctx context.Context, userID, endpoint string) error {
	args := m.Called(userID, endpoint)
	return args.Error(0)
}

func (m *MockPushSubscriptionsStore) DeleteByEndpointAdmin(ctx context.Context, endpoint string) error {
	args := m.Called(endpoint)
	return args.Error(0)
}

func (m *MockPushSubscriptionsStore) ListByRole(ctx context.Context, role *UserRole) ([]PushSubscription, error) {
	args := m.Called(role)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]PushSubscription), args.Error(1)
}

func (m *MockPushSubscriptionsStore) ListByMealGroup(ctx context.Context, group string) ([]PushSubscription, error) {
	args := m.Called(group)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]PushSubscription), args.Error(1)
}

func (m *MockPushSubscriptionsStore) ListByUserIDs(ctx context.Context, userIDs []string) ([]PushSubscription, error) {
	args := m.Called(userIDs)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]PushSubscription), args.Error(1)
}

// MockScheduledNotificationsStore is a mock implementation of the ScheduledNotifications interface
type MockScheduledNotificationsStore struct {
	mock.Mock
}

func (m *MockScheduledNotificationsStore) Create(ctx context.Context, n *ScheduledNotification) error {
	args := m.Called(n)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) GetByID(ctx context.Context, id string) (*ScheduledNotification, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ScheduledNotification), args.Error(1)
}

func (m *MockScheduledNotificationsStore) List(ctx context.Context) ([]ScheduledNotification, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScheduledNotification), args.Error(1)
}

func (m *MockScheduledNotificationsStore) ListSentForUser(ctx context.Context, role UserRole, mealGroup *string, limit int) ([]ScheduledNotification, error) {
	args := m.Called(role, mealGroup, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScheduledNotification), args.Error(1)
}

func (m *MockScheduledNotificationsStore) PendingMealGroups(ctx context.Context) ([]string, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]string), args.Error(1)
}

func (m *MockScheduledNotificationsStore) Update(ctx context.Context, n *ScheduledNotification) error {
	args := m.Called(n)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) ClaimDue(ctx context.Context, now time.Time, lease time.Duration, maxAttempts, limit int) ([]ScheduledNotification, error) {
	args := m.Called(now, lease, maxAttempts, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ScheduledNotification), args.Error(1)
}

func (m *MockScheduledNotificationsStore) MarkSent(ctx context.Context, id string, recipientCount int) error {
	args := m.Called(id, recipientCount)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) ReleaseClaim(ctx context.Context, id, cause string) error {
	args := m.Called(id, cause)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) MarkFailed(ctx context.Context, id, cause string) error {
	args := m.Called(id, cause)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) ReleaseUnattempted(ctx context.Context, ids []string) error {
	args := m.Called(ids)
	return args.Error(0)
}

func (m *MockScheduledNotificationsStore) GenerateFromSchedule(ctx context.Context, lead time.Duration, targetRole *UserRole, createdBy string, now time.Time) (*ScheduleNotificationGenerationResult, error) {
	args := m.Called(lead, targetRole, createdBy, now)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*ScheduleNotificationGenerationResult), args.Error(1)
}

// MockWalkInsStore is a mock implementation of the WalkIns interface
type MockWalkInsStore struct {
	mock.Mock
}

func (m *MockWalkInsStore) State(ctx context.Context, userID string) (WalkInState, error) {
	args := m.Called(userID)
	return args.Get(0).(WalkInState), args.Error(1)
}

func (m *MockWalkInsStore) Position(ctx context.Context, userID string) (int, int, error) {
	args := m.Called(userID)
	return args.Int(0), args.Int(1), args.Error(2)
}

func (m *MockWalkInsStore) Enqueue(ctx context.Context, userID string) (bool, int, error) {
	args := m.Called(userID)
	return args.Bool(0), args.Int(1), args.Error(2)
}

func (m *MockWalkInsStore) PromoteNext(ctx context.Context, count int, promotedBy string) ([]User, error) {
	args := m.Called(count, promotedBy)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]User), args.Error(1)
}

func (m *MockWalkInsStore) QueueDepth(ctx context.Context) (int, int, error) {
	args := m.Called()
	return args.Int(0), args.Int(1), args.Error(2)
}

func (m *MockWalkInsStore) List(ctx context.Context) ([]WalkIn, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]WalkIn), args.Error(1)
}

// returns a Storage with all mock implementations
type MockReferralsStore struct {
	mock.Mock
}

func (m *MockReferralsStore) List(ctx context.Context) ([]Referral, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]Referral), args.Error(1)
}

func (m *MockReferralsStore) Create(ctx context.Context, ref *Referral) error {
	args := m.Called(ref)
	return args.Error(0)
}

func (m *MockReferralsStore) Update(ctx context.Context, ref *Referral) error {
	args := m.Called(ref)
	return args.Error(0)
}

func (m *MockReferralsStore) Delete(ctx context.Context, id string) error {
	args := m.Called(id)
	return args.Error(0)
}

func (m *MockReferralsStore) ListSignups(ctx context.Context, id string) ([]ReferralSignup, error) {
	args := m.Called(id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]ReferralSignup), args.Error(1)
}

func (m *MockReferralsStore) RecordVisit(ctx context.Context, code string) error {
	args := m.Called(code)
	return args.Error(0)
}

func (m *MockReferralsStore) RecordPending(ctx context.Context, email, code string) error {
	args := m.Called(email, code)
	return args.Error(0)
}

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

// MockDecisionReleasesStore is a mock implementation of the DecisionReleases interface
type MockDecisionReleasesStore struct {
	mock.Mock
}

func (m *MockDecisionReleasesStore) Preview(ctx context.Context, filter DecisionReleaseFilter) (*DecisionReleasePreview, error) {
	args := m.Called(filter)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DecisionReleasePreview), args.Error(1)
}

func (m *MockDecisionReleasesStore) Create(ctx context.Context, filter DecisionReleaseFilter, releasedBy string) (*DecisionRelease, error) {
	args := m.Called(filter, releasedBy)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DecisionRelease), args.Error(1)
}

func (m *MockDecisionReleasesStore) List(ctx context.Context) ([]DecisionRelease, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]DecisionRelease), args.Error(1)
}

func (m *MockDecisionReleasesStore) Undo(ctx context.Context, id string, undoneBy string) error {
	args := m.Called(id, undoneBy)
	return args.Error(0)
}

// MockDirectoryStore is a mock implementation of the Directory interface
type MockDirectoryStore struct {
	mock.Mock
}

func (m *MockDirectoryStore) GetStatus(ctx context.Context, userID string) (*DirectoryStatus, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DirectoryStatus), args.Error(1)
}

func (m *MockDirectoryStore) ListMembers(ctx context.Context, viewerID string, includeHidden bool, f DirectoryFilter) ([]DirectoryMember, int, error) {
	args := m.Called(viewerID, includeHidden, f)
	if args.Get(0) == nil {
		return nil, args.Int(1), args.Error(2)
	}
	return args.Get(0).([]DirectoryMember), args.Int(1), args.Error(2)
}

func (m *MockDirectoryStore) Summarize(ctx context.Context, viewerID string) (*DirectorySummary, error) {
	args := m.Called(viewerID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DirectorySummary), args.Error(1)
}

func (m *MockDirectoryStore) GetMember(ctx context.Context, viewerID, userID string) (*DirectoryMember, error) {
	args := m.Called(viewerID, userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DirectoryMember), args.Error(1)
}

func (m *MockDirectoryStore) GetSelf(ctx context.Context, userID string) (*DirectorySelf, error) {
	args := m.Called(userID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*DirectorySelf), args.Error(1)
}

func (m *MockDirectoryStore) UpsertProfile(ctx context.Context, userID string, p *DirectoryProfile, discordUsername, sponsorID *string) error {
	args := m.Called(userID, p, discordUsername, sponsorID)
	return args.Error(0)
}

func (m *MockDirectoryStore) MarkWelcomed(ctx context.Context, userID string) error {
	args := m.Called(userID)
	return args.Error(0)
}

func (m *MockDirectoryStore) SetHidden(ctx context.Context, userID string, hidden bool) error {
	args := m.Called(userID, hidden)
	return args.Error(0)
}

func (m *MockDirectoryStore) SetHiddenBySelf(ctx context.Context, userID string, hidden bool) error {
	args := m.Called(userID, hidden)
	return args.Error(0)
}

func (m *MockDirectoryStore) Connect(ctx context.Context, requesterID, addresseeID string, note *string, maxPending int) (ConnectOutcome, error) {
	args := m.Called(requesterID, addresseeID, note, maxPending)
	return args.Get(0).(ConnectOutcome), args.Error(1)
}

func (m *MockDirectoryStore) RespondToConnection(ctx context.Context, connectionID, addresseeID string, accept bool) (string, error) {
	args := m.Called(connectionID, addresseeID, accept)
	return args.String(0), args.Error(1)
}

func (m *MockDirectoryStore) DeleteConnection(ctx context.Context, connectionID, userID string) error {
	args := m.Called(connectionID, userID)
	return args.Error(0)
}

// MockUserNotificationsStore is a mock implementation of the UserNotifications interface
type MockUserNotificationsStore struct {
	mock.Mock
}

func (m *MockUserNotificationsStore) Create(ctx context.Context, n *UserNotification) error {
	args := m.Called(n)
	return args.Error(0)
}

func (m *MockUserNotificationsStore) ListForUser(ctx context.Context, userID string, limit int) ([]UserNotification, error) {
	args := m.Called(userID, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]UserNotification), args.Error(1)
}

// MockEmailTemplatesStore is a mock implementation of the EmailTemplates interface
type MockEmailTemplatesStore struct {
	mock.Mock
}

func (m *MockEmailTemplatesStore) List(ctx context.Context) ([]EmailTemplate, error) {
	args := m.Called()
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EmailTemplate), args.Error(1)
}

func (m *MockEmailTemplatesStore) Get(ctx context.Context, key string) (*EmailTemplate, error) {
	args := m.Called(key)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*EmailTemplate), args.Error(1)
}

func (m *MockEmailTemplatesStore) Save(ctx context.Context, t *EmailTemplate, upsert bool, savedBy string) error {
	args := m.Called(t, upsert, savedBy)
	return args.Error(0)
}

func (m *MockEmailTemplatesStore) Delete(ctx context.Context, key string) error {
	args := m.Called(key)
	return args.Error(0)
}

func (m *MockEmailTemplatesStore) ListVersions(ctx context.Context, key string, limit int) ([]EmailTemplateVersion, error) {
	args := m.Called(key, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EmailTemplateVersion), args.Error(1)
}

// MockEmailSendsStore is a mock implementation of the EmailSends interface
type MockEmailSendsStore struct {
	mock.Mock
}

func (m *MockEmailSendsStore) Recipients(ctx context.Context, audience EmailAudience, templateKey string) ([]EmailRecipient, error) {
	args := m.Called(audience, templateKey)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EmailRecipient), args.Error(1)
}

func (m *MockEmailSendsStore) Create(ctx context.Context, send *EmailSend, sentBy string, recipients []EmailRecipient) error {
	args := m.Called(send, sentBy, recipients)
	return args.Error(0)
}

func (m *MockEmailSendsStore) MarkRecipient(ctx context.Context, sendID, email string, sendErr error) error {
	args := m.Called(sendID, email, sendErr)
	return args.Error(0)
}

func (m *MockEmailSendsStore) Finish(ctx context.Context, sendID string) error {
	args := m.Called(sendID)
	return args.Error(0)
}

func (m *MockEmailSendsStore) List(ctx context.Context, limit int) ([]EmailSend, error) {
	args := m.Called(limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EmailSend), args.Error(1)
}

func (m *MockEmailSendsStore) ListFailures(ctx context.Context, sendID string) ([]EmailSendFailure, error) {
	args := m.Called(sendID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]EmailSendFailure), args.Error(1)
}
