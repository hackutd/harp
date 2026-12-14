package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

var (
	ErrNotFound           = errors.New("resource not found")
	ErrConflict           = errors.New("resource already exists")
	ErrInsufficientPoints = errors.New("insufficient points")
	ErrNotCheckedIn       = errors.New("not checked in")
	QueryTimeoutDuration  = time.Second * 5
)

// Travel decision conflicts. Each wraps ErrConflict so existing callers that
// only check for a conflict keep working, while handlers that care can report
// exactly why the decision was refused.
var (
	// ErrTravelNotRequested is returned when the applicant never opted into
	// travel reimbursement, so there is nothing to decide.
	ErrTravelNotRequested = fmt.Errorf("%w: applicant did not request travel reimbursement", ErrConflict)
	// ErrTravelStatusNotDecidable is returned when the application is in a
	// status that cannot carry a travel decision (draft or rejected).
	ErrTravelStatusNotDecidable = fmt.Errorf("%w: application status does not allow a travel decision", ErrConflict)
	// ErrTravelRSVPSubmitted is returned when the hacker has already submitted
	// their travel RSVP, which pins the travel status until it is reset.
	ErrTravelRSVPSubmitted = fmt.Errorf("%w: travel rsvp already submitted", ErrConflict)
)

type Storage struct {
	Users                  UsersRepository
	Application            ApplicationRepository
	Settings               SettingsRepository
	Hackathon              HackathonRepository
	Scans                  ScansRepository
	ApplicationReviews     ApplicationReviewsRepository
	Schedule               ScheduleRepository
	ScheduleTags           ScheduleTagsRepository
	Sponsors               SponsorsRepository
	SponsorTeam            SponsorTeamRepository
	SponsorAccess          SponsorAccessRepository
	FAQs                   FAQsRepository
	HackerLinks            HackerLinksRepository
	ChatFacts              ChatFactsRepository
	ChatBlocks             ChatBlocksRepository
	ChatStarters           ChatStartersRepository
	PushSubscriptions      PushSubscriptionsRepository
	ScheduledNotifications ScheduledNotificationsRepository
	Referrals              ReferralsRepository
	DecisionReleases       DecisionReleasesRepository
	Directory              DirectoryRepository
	EmailTemplates         EmailTemplatesRepository
	EmailSends             EmailSendsRepository
	UserNotifications      UserNotificationsRepository
	WalkIns                WalkInsRepository
	Hardware               HardwareRepository
	Teams                  TeamsRepository
	Codes                  CodesRepository
	Prints                 PrintsRepository
	Jury                   JuryRepository
}

type UsersRepository interface {
	GetBySuperTokensID(ctx context.Context, supertokensUserID string) (*User, error)
	GetByID(ctx context.Context, id string) (*User, error)
	GetByEmail(ctx context.Context, email string) (*User, error)
	Create(ctx context.Context, user *User) error
	UpdateProfilePicture(ctx context.Context, supertokensUserID string, pictureURL *string) error
	SetPhoto(ctx context.Context, userID string, photoPath *string) (*string, error)
	UpdateTheme(ctx context.Context, userID string, theme Theme) error
	MarkNotificationsSeen(ctx context.Context, userID string) error
	UpdateSuperTokensID(ctx context.Context, userID string, supertokensUserID string) (*User, error)
	Search(ctx context.Context, query string, limit int, offset int) (*UserSearchResult, error)
	ListByEmailOrDomain(ctx context.Context, email, domain string, limit int) (*UserSearchResult, error)
	UpdateRole(ctx context.Context, userID string, role UserRole) (*User, error)
	GetByRole(ctx context.Context, role UserRole) ([]User, error)
	Delete(ctx context.Context, userID string) (*DeletedUserPaths, error)
	ListUsers(ctx context.Context, filters UserListFilters, cursor *UserCursor, direction PaginationDirection, limit int) (*UserListResult, error)
}

type ApplicationRepository interface {
	GetByUserID(ctx context.Context, userID string) (*Application, error)
	GetByID(ctx context.Context, id string) (*Application, error)
	GetCheckInEligibility(ctx context.Context, userID string) (*CheckInEligibility, error)
	Create(ctx context.Context, app *Application) error
	Update(ctx context.Context, app *Application) error
	Submit(ctx context.Context, app *Application, travelOptInFieldID string) error
	SubmitRSVP(ctx context.Context, app *Application) error
	WithdrawRSVP(ctx context.Context, app *Application) error
	ForfeitPendingRSVPs(ctx context.Context, ids []string) (int64, error)
	Admit(ctx context.Context, userID, admittedBy string) error
	SubmitTravelRSVP(ctx context.Context, app *Application) error
	List(ctx context.Context, filters ApplicationListFilters, cursor *ApplicationCursor, direction PaginationDirection, limit int) (*ApplicationListResult, error)
	GetStats(ctx context.Context) (*ApplicationStats, error)
	GetTimeline(ctx context.Context, tz string) ([]ApplicationTimelinePoint, error)
	GetEventTimeline(ctx context.Context, tz string) ([]EventTimelinePoint, error)
	SetStatus(ctx context.Context, id string, status ApplicationStatus) (*Application, error)
	SetTravelStatus(ctx context.Context, id string, status TravelStatus, approvedAmountCents *int64) (*Application, error)
	GetFormOperationsStats(ctx context.Context) (*FormOperationsStats, error)
	ResetRSVP(ctx context.Context, id string) (*Application, []string, error)
	SetRSVPStatus(ctx context.Context, id string, status RSVPStatus) (*Application, error)
	ReleaseDecision(ctx context.Context, id string) (*Application, error)
	ResetTravelRSVP(ctx context.Context, id string) (*Application, []string, error)
	GetDecisionEmailRecipients(ctx context.Context, statuses []ApplicationStatus, kind DecisionEmailKind, onlyUnsent bool, releaseID string) ([]DecisionEmailRecipient, error)
	CountSubmittedByStatus(ctx context.Context, before time.Time) (map[ApplicationStatus]int, error)
	SetDecisionEmailSent(ctx context.Context, applicationIDs []string, kind DecisionEmailKind, sent bool) error
	GetDecisionEmailStats(ctx context.Context) (*DecisionEmailStats, error)
	SetMealGroup(ctx context.Context, id string, mealGroup string) (*string, error)
	GetMealGroupByUserID(ctx context.Context, userID string) (*string, error)
	ListForSponsor(ctx context.Context, q SponsorApplicantQuery, cursor *ApplicationCursor, direction PaginationDirection, limit int) (*SponsorApplicantListResult, error)
	ListAllForSponsor(ctx context.Context, q SponsorApplicantQuery, max int) ([]SponsorApplicant, error)
	ListResumesForSponsor(ctx context.Context, q SponsorApplicantQuery, offset, limit int) ([]SponsorApplicant, error)
	GetForSponsor(ctx context.Context, id string, consentField string, sponsorID string) (*SponsorApplicant, error)
	StatsForSponsor(ctx context.Context, consentField string, sponsorID string) (*SponsorApplicantStats, error)
}

type SettingsRepository interface {
	// GetMany reads several settings in one round trip and primes the
	// cache, so the typed getters that follow cost no further queries.
	GetMany(ctx context.Context, keys ...string) (map[string]json.RawMessage, error)
	GetApplicationSchema(ctx context.Context) ([]ApplicationSchemaField, error)
	UpdateApplicationSchema(ctx context.Context, fields []ApplicationSchemaField) error
	GetRSVPSchema(ctx context.Context) ([]ApplicationSchemaField, error)
	UpdateRSVPSchema(ctx context.Context, fields []ApplicationSchemaField) error
	GetRSVPEnabled(ctx context.Context) (bool, error)
	SetRSVPEnabled(ctx context.Context, enabled bool) error
	GetTravelApplicationsEnabled(ctx context.Context) (bool, error)
	SetTravelApplicationsEnabled(ctx context.Context, enabled bool) error
	GetCheckInRequiresRSVP(ctx context.Context) (bool, error)
	SetCheckInRequiresRSVP(ctx context.Context, enabled bool) error
	GetTravelRSVPSchema(ctx context.Context) ([]ApplicationSchemaField, error)
	UpdateTravelRSVPSchema(ctx context.Context, fields []ApplicationSchemaField) error
	GetHardwareRequestSchema(ctx context.Context) ([]ApplicationSchemaField, error)
	UpdateHardwareRequestSchema(ctx context.Context, fields []ApplicationSchemaField) error
	GetHardwareRequestsEnabled(ctx context.Context) (bool, error)
	SetHardwareRequestsEnabled(ctx context.Context, enabled bool) error
	GetPrintRequestSchema(ctx context.Context) ([]ApplicationSchemaField, error)
	UpdatePrintRequestSchema(ctx context.Context, fields []ApplicationSchemaField) error
	GetPrintRequestsEnabled(ctx context.Context) (bool, error)
	SetPrintRequestsEnabled(ctx context.Context, enabled bool) error
	GetCodesEnabled(ctx context.Context) (bool, error)
	SetCodesEnabled(ctx context.Context, enabled bool) error
	GetPrintBedSize(ctx context.Context) (PrintBedSize, error)
	SetPrintBedSize(ctx context.Context, bed PrintBedSize) error
	// RestoreDefaultFormSchema overwrites one of the editable form
	// schemas with the default HARP ships with.
	RestoreDefaultFormSchema(ctx context.Context, key string) error
	GetTravelRSVPEnabled(ctx context.Context) (bool, error)
	SetTravelRSVPEnabled(ctx context.Context, enabled bool) error
	GetReviewsPerApplication(ctx context.Context) (int, error)
	SetReviewsPerApplication(ctx context.Context, value int) error
	GetAllReviewAssignmentToggles(ctx context.Context) ([]ReviewAssignmentEntry, error)
	GetReviewAssignmentToggle(ctx context.Context, superAdminID string) (bool, error)
	SetReviewAssignmentToggle(ctx context.Context, superAdminID string, enabled bool) error
	GetAdminScheduleEditEnabled(ctx context.Context) (bool, error)
	SetAdminScheduleEditEnabled(ctx context.Context, enabled bool) error
	GetHackathonDateRange(ctx context.Context) (HackathonDateRange, error)
	SetHackathonDateRange(ctx context.Context, dateRange HackathonDateRange) error
	GetPointsName(ctx context.Context) (string, error)
	SetPointsName(ctx context.Context, name string) error
	GetPointsEnabled(ctx context.Context) (bool, error)
	SetPointsEnabled(ctx context.Context, enabled bool) error
	GetHackathonName(ctx context.Context) (string, error)
	SetHackathonName(ctx context.Context, name string) error
	GetContactEmail(ctx context.Context) (string, error)
	SetContactEmail(ctx context.Context, email string) error
	GetFromEmail(ctx context.Context) (string, error)
	SetFromEmail(ctx context.Context, email string) error
	GetFromName(ctx context.Context) (string, error)
	SetFromName(ctx context.Context, name string) error
	GetApplicationDueDate(ctx context.Context) (string, error)
	SetApplicationDueDate(ctx context.Context, date string) error
	GetPriorityDeadline(ctx context.Context) (*time.Time, error)
	SetPriorityDeadline(ctx context.Context, deadline *time.Time) error
	GetPrivacyPolicyURL(ctx context.Context) (string, error)
	SetPrivacyPolicyURL(ctx context.Context, url string) error
	GetTermsURL(ctx context.Context) (string, error)
	SetTermsURL(ctx context.Context, url string) error
	GetScanTypes(ctx context.Context) ([]ScanType, error)
	UpdateScanTypes(ctx context.Context, scanTypes []ScanType) error
	GetScanStats(ctx context.Context) (map[string]int, error)
	GetMealGroups(ctx context.Context) ([]string, error)
	SetMealGroups(ctx context.Context, groups []string) error
	GetMealGroupStats(ctx context.Context) (map[string]int, error)
	GetSponsorTierOrder(ctx context.Context) ([]string, error)
	SetSponsorTierOrder(ctx context.Context, tiers []string) error
	GetApplicationsEnabled(ctx context.Context) (bool, error)
	SetApplicationsEnabled(ctx context.Context, enabled bool) error
	GetAdminSponsorEditEnabled(ctx context.Context) (bool, error)
	SetAdminSponsorEditEnabled(ctx context.Context, enabled bool) error
	GetAdminFAQEditEnabled(ctx context.Context) (bool, error)
	SetAdminFAQEditEnabled(ctx context.Context, enabled bool) error
	GetSponsorPortal(ctx context.Context) (SponsorPortalSettings, error)
	SetSponsorPortal(ctx context.Context, settings SponsorPortalSettings) error
	GetChatRequestsPerHour(ctx context.Context) (int, error)
	SetChatRequestsPerHour(ctx context.Context, count int) error
	GetChatEnabled(ctx context.Context) (bool, error)
	SetChatEnabled(ctx context.Context, enabled bool) error
	GetChatHackerpack(ctx context.Context) (*ChatHackerpack, error)
	SetChatHackerpack(ctx context.Context, hackerpack *ChatHackerpack) error
	GetChatHackerpackURL(ctx context.Context) (string, error)
	SetChatHackerpackURL(ctx context.Context, url string) error
}

type HackathonRepository interface {
	CurrentID(ctx context.Context) (string, error)
	List(ctx context.Context) ([]Hackathon, error)
	Reset(ctx context.Context, opts ResetOptions) (*ResetPaths, error)
}

type ScansRepository interface {
	Create(ctx context.Context, scan *Scan) error
	CreatePurchase(ctx context.Context, scan *Scan) (int, error)
	GetByUserID(ctx context.Context, userID string) ([]Scan, error)
	GetStats(ctx context.Context) ([]ScanStat, error)
	HasCheckIn(ctx context.Context, userID string, checkInTypes []string) (bool, error)
	DeleteCheckIns(ctx context.Context, userID string, checkInTypes []string) (int64, error)
	GetTotalPointsByUserID(ctx context.Context, userID string) (int, error)
	RebalanceStats(ctx context.Context) ([]ScanStat, error)
}

type ApplicationReviewsRepository interface {
	SubmitVote(ctx context.Context, reviewID string, adminID string, vote ReviewVote, travelVote *bool, notes *string) (*ApplicationReview, error)
	GetTravelStatusByReviewID(ctx context.Context, reviewID string, adminID string) (TravelStatus, error)
	GetPendingByAdminID(ctx context.Context, adminID string) ([]ApplicationReviewWithDetails, error)
	GetCompletedByAdminID(ctx context.Context, adminID string) ([]ApplicationReviewWithDetails, error)
	GetNotesByApplicationID(ctx context.Context, applicationID string) ([]ReviewNote, error)
	GetLeaderboard(ctx context.Context) ([]ReviewerStats, error)
	BatchAssign(ctx context.Context, reviewsPerApp int) (*BatchAssignmentResult, error)
	ClaimForAdmin(ctx context.Context, adminID string, reviewsPerApp, limit int) (int, error)
	UpdateAIAssessment(ctx context.Context, applicationID string, adminID string, patch AIAssessmentPatch) (*AIAssessment, error)
	CheckAssignment(ctx context.Context, applicationID string, adminID string) error
}

type ScheduleRepository interface {
	List(ctx context.Context) ([]ScheduleItem, error)
	Create(ctx context.Context, item *ScheduleItem) error
	Update(ctx context.Context, item *ScheduleItem) error
	Delete(ctx context.Context, id string) error
}

type ScheduleTagsRepository interface {
	List(ctx context.Context) ([]ScheduleTag, error)
	Create(ctx context.Context, tag *ScheduleTag) error
	Update(ctx context.Context, tag *ScheduleTag) error
	Delete(ctx context.Context, id string) error
}

type SponsorsRepository interface {
	List(ctx context.Context) ([]Sponsor, error)
	Create(ctx context.Context, sponsor *Sponsor) error
	Update(ctx context.Context, sponsor *Sponsor) error
	Delete(ctx context.Context, id string) error
	RenameTier(ctx context.Context, from, to string) error
	GetByID(ctx context.Context, id string) (*Sponsor, error)
	UpdateLogo(ctx context.Context, id string, logoData string, logoContentType string) error
	ShareBooth(ctx context.Context, sponsorID, userID string) error
	UnshareBooth(ctx context.Context, sponsorID, userID string) error
	HasSharedBooth(ctx context.Context, sponsorID, userID string) (bool, error)
}

type SponsorTeamRepository interface {
	ListNotes(ctx context.Context, sponsorID, applicationID string) ([]SponsorApplicantNote, error)
	SaveNote(ctx context.Context, sponsorID, applicationID, authorID, notes string) error
	SetStar(ctx context.Context, sponsorID, applicationID, userID string, starred bool) error
	SetViewed(ctx context.Context, sponsorID, applicationID, userID string, viewed bool) error
	ListMembers(ctx context.Context, sponsorID string) ([]SponsorTeamMember, error)
}

type SponsorAccessRepository interface {
	List(ctx context.Context) ([]SponsorAccess, error)
	Create(ctx context.Context, access *SponsorAccess) error
	Update(ctx context.Context, access *SponsorAccess) error
	Delete(ctx context.Context, id string) error
	FindActive(ctx context.Context, email string) (*SponsorAccess, error)
}

type FAQsRepository interface {
	List(ctx context.Context) ([]FAQ, error)
	Create(ctx context.Context, faq *FAQ) error
	Update(ctx context.Context, faq *FAQ) error
	Delete(ctx context.Context, id string) error
}

type HackerLinksRepository interface {
	List(ctx context.Context) ([]HackerLink, error)
	Create(ctx context.Context, link *HackerLink) error
	Update(ctx context.Context, link *HackerLink) error
	Delete(ctx context.Context, id string) error
}

type ChatFactsRepository interface {
	List(ctx context.Context) ([]ChatFact, error)
	Create(ctx context.Context, fact *ChatFact) error
	Update(ctx context.Context, fact *ChatFact) error
	Delete(ctx context.Context, id string) error
}

type ChatBlocksRepository interface {
	ActiveUntil(ctx context.Context, userID string) (time.Time, error)
	Strike(ctx context.Context, block *ChatBlock, window time.Duration) (bool, error)
	ListActive(ctx context.Context) ([]ChatBlock, error)
	Unblock(ctx context.Context, userID string) error
}

type ChatStartersRepository interface {
	List(ctx context.Context) ([]ChatStarter, error)
	Create(ctx context.Context, starter *ChatStarter, max int) error
	Update(ctx context.Context, starter *ChatStarter) error
	Delete(ctx context.Context, id string) error
}

type PushSubscriptionsRepository interface {
	Upsert(ctx context.Context, sub *PushSubscription) error
	DeleteByEndpoint(ctx context.Context, userID, endpoint string) error
	DeleteByEndpointAdmin(ctx context.Context, endpoint string) error
	ListByRole(ctx context.Context, role *UserRole) ([]PushSubscription, error)
	ListByMealGroup(ctx context.Context, group string) ([]PushSubscription, error)
	ListByUserIDs(ctx context.Context, userIDs []string) ([]PushSubscription, error)
}

type ScheduledNotificationsRepository interface {
	Create(ctx context.Context, n *ScheduledNotification) error
	GetByID(ctx context.Context, id string) (*ScheduledNotification, error)
	List(ctx context.Context) ([]ScheduledNotification, error)
	ListSentForUser(ctx context.Context, role UserRole, mealGroup *string, limit int) ([]ScheduledNotification, error)
	PendingMealGroups(ctx context.Context) ([]string, error)
	Update(ctx context.Context, n *ScheduledNotification) error
	Delay(ctx context.Context, ids []string, d time.Duration) (int, error)
	Delete(ctx context.Context, id string) error
	ClaimDue(ctx context.Context, now time.Time, lease time.Duration, maxAttempts, limit int) ([]ScheduledNotification, error)
	MarkSent(ctx context.Context, id string, recipientCount int) error
	ReleaseClaim(ctx context.Context, id, cause string) error
	MarkFailed(ctx context.Context, id, cause string) error
	ReleaseUnattempted(ctx context.Context, ids []string) error
	GenerateFromSchedule(ctx context.Context, lead time.Duration, targetRole *UserRole, createdBy string, now time.Time) (*ScheduleNotificationGenerationResult, error)
}

type ReferralsRepository interface {
	List(ctx context.Context) ([]Referral, error)
	Create(ctx context.Context, ref *Referral) error
	Update(ctx context.Context, ref *Referral) error
	Delete(ctx context.Context, id string) error
	ListSignups(ctx context.Context, id string) ([]ReferralSignup, error)
	RecordVisit(ctx context.Context, code string) error
	RecordPending(ctx context.Context, email, code string) error
}

type DecisionReleasesRepository interface {
	Preview(ctx context.Context, filter DecisionReleaseFilter) (*DecisionReleasePreview, error)
	Create(ctx context.Context, filter DecisionReleaseFilter, releasedBy string) (*DecisionRelease, error)
	List(ctx context.Context) ([]DecisionRelease, error)
	Undo(ctx context.Context, id string, undoneBy string) error
}

type DirectoryRepository interface {
	GetStatus(ctx context.Context, userID string) (*DirectoryStatus, error)
	ListMembers(ctx context.Context, viewerID string, includeHidden bool, f DirectoryFilter) ([]DirectoryMember, int, error)
	Summarize(ctx context.Context, viewerID string) (*DirectorySummary, error)
	ListTeams(ctx context.Context, viewerID string, includeHidden bool, q string, limit, offset int) ([]DirectoryTeam, int, error)
	GetMember(ctx context.Context, viewerID, userID string) (*DirectoryMember, error)
	GetSelf(ctx context.Context, userID string) (*DirectorySelf, error)
	UpsertProfile(ctx context.Context, userID string, p *DirectoryProfile, discordUsername, sponsorID *string) error
	MarkWelcomed(ctx context.Context, userID string) error
	SetHidden(ctx context.Context, userID string, hidden bool) error
	SetHiddenBySelf(ctx context.Context, userID string, hidden bool) error
	Connect(ctx context.Context, requesterID, addresseeID string, note *string, maxPending int) (ConnectOutcome, error)
	RespondToConnection(ctx context.Context, connectionID, addresseeID string, accept bool) (string, error)
	DeleteConnection(ctx context.Context, connectionID, userID string) error
}

type EmailTemplatesRepository interface {
	List(ctx context.Context) ([]EmailTemplate, error)
	Get(ctx context.Context, key string) (*EmailTemplate, error)
	Save(ctx context.Context, t *EmailTemplate, upsert bool, savedBy string) error
	Delete(ctx context.Context, key string) error
	ListVersions(ctx context.Context, key string, limit int) ([]EmailTemplateVersion, error)
}

type EmailSendsRepository interface {
	Recipients(ctx context.Context, audience EmailAudience, templateKey string) ([]EmailRecipient, error)
	Create(ctx context.Context, send *EmailSend, sentBy string, recipients []EmailRecipient) error
	MarkRecipient(ctx context.Context, sendID, email string, sendErr error) error
	Finish(ctx context.Context, sendID string) error
	List(ctx context.Context, limit int) ([]EmailSend, error)
	ListFailures(ctx context.Context, sendID string) ([]EmailSendFailure, error)
}

type UserNotificationsRepository interface {
	Create(ctx context.Context, n *UserNotification) error
	ListForUser(ctx context.Context, userID string, limit int) ([]UserNotification, error)
}

type PrintsRepository interface {
	GetJob(ctx context.Context, id string) (*PrintJob, error)
	CreateJob(ctx context.Context, requesterID, teamID string, memberIDs []string, file PrintFile, copies int, responses json.RawMessage) (*PrintJob, error)
	ListForUser(ctx context.Context, userID string) ([]PrintJob, error)
	CountActiveForTeam(ctx context.Context, teamID string) (int, error)
	ReplaceFile(ctx context.Context, id, userID string, file PrintFile, message string) (*PrintJob, error)
	Reply(ctx context.Context, id, userID, message string) (*PrintJob, error)
	Cancel(ctx context.Context, id, userID string) (*PrintJob, error)
	Act(ctx context.Context, id, adminID string, action PrintAction, in PrintActionInput) (*PrintJob, error)
	List(ctx context.Context, filter, q string) ([]PrintJob, error)
	Counts(ctx context.Context) (PrintJobCounts, error)
	PrinterStates(ctx context.Context) ([]PrinterState, error)
	QueueClock(ctx context.Context) (PrintQueueClock, error)
	ListPrinters(ctx context.Context) ([]Printer, error)
	CreatePrinter(ctx context.Context, p *Printer) error
	UpdatePrinter(ctx context.Context, p *Printer) error
	DeletePrinter(ctx context.Context, id string) error
}

type HardwareRepository interface {
	ListItems(ctx context.Context, includeHidden bool) ([]HardwareItem, error)
	GetItem(ctx context.Context, id string) (*HardwareItem, error)
	CreateItem(ctx context.Context, item *HardwareItem) error
	UpdateItem(ctx context.Context, item *HardwareItem) error
	DeleteItem(ctx context.Context, id string) error
	UpdatePhoto(ctx context.Context, id, data, contentType string) error
	Eligibility(ctx context.Context, userID string) (HardwareEligibility, error)
	ResolveTeam(ctx context.Context, emails []string) ([]HardwareTeamMember, error)
	CreateRequest(ctx context.Context, requesterID, teamID string, memberIDs []string, lines []HardwareLineQuantity, responses json.RawMessage) (*HardwareRequest, error)
	GetRequest(ctx context.Context, id string) (*HardwareRequest, error)
	ListForUser(ctx context.Context, userID string) ([]HardwareRequest, error)
	CountOpenForTeam(ctx context.Context, teamID string) (int, error)
	List(ctx context.Context, filter, q string) ([]HardwareRequest, error)
	Counts(ctx context.Context) (HardwareRequestCounts, error)
	// Approve also reports whether it replaced a live hold rather than
	// granting a first or lapsed one.
	Approve(ctx context.Context, id, adminID string, lines []HardwareLineQuantity, note string) (*HardwareRequest, bool, error)
	Reject(ctx context.Context, id, adminID, note string) (*HardwareRequest, error)
	Cancel(ctx context.Context, id, userID string) (*HardwareRequest, error)
	Checkout(ctx context.Context, id, adminID string, checkout HardwareCheckout) (*HardwareRequest, error)
	Return(ctx context.Context, id string, ret HardwareReturn) (*HardwareRequest, error)
	ClaimLapsedHolds(ctx context.Context) ([]HardwareRequest, error)
}

type TeamsRepository interface {
	Get(ctx context.Context, teamID string) (*Team, error)
	GetForUser(ctx context.Context, userID string) (*Team, error)
	Create(ctx context.Context, userID, name string) (*Team, error)
	EnsureForUser(ctx context.Context, userID, baseName string) (*Team, error)
	Rename(ctx context.Context, teamID, name string) error
	SetPhoto(ctx context.Context, teamID string, photoPath *string) (*string, error)
	Invite(ctx context.Context, teamID, inviterID, inviteeID string) (*TeamInvite, error)
	CancelInvite(ctx context.Context, teamID, inviteID string) error
	ListInvitesFor(ctx context.Context, userID string) ([]TeamInvite, error)
	// AcceptInvite and RemoveMember also return the photo path of a team
	// leaving deleted, for the caller to remove from storage.
	AcceptInvite(ctx context.Context, inviteID, userID string) (*Team, *string, error)
	DeclineInvite(ctx context.Context, inviteID, userID string) error
	RemoveMember(ctx context.Context, teamID, userID string) (*string, error)
	List(ctx context.Context, q string) ([]Team, error)
}

type CodesRepository interface {
	ListPools(ctx context.Context) ([]CodePool, error)
	GetPool(ctx context.Context, sponsorID string) (*CodePool, error)
	CreatePool(ctx context.Context, p *CodePool) error
	UpdatePool(ctx context.Context, p *CodePool) error
	UpdatePoolSchema(ctx context.Context, sponsorID string, fields []ApplicationSchemaField) error
	DeletePool(ctx context.Context, sponsorID string) error
	ImportCodes(ctx context.Context, sponsorID string, codes []string) (int, error)
	HeldCodes(ctx context.Context, userID string, teamID *string) (map[string]string, error)
	LatestRequests(ctx context.Context, userID string, teamID *string) (map[string]CodeRequest, error)
	Claim(ctx context.Context, sponsorID string, owner CodeOwner) (string, error)
	GetRequest(ctx context.Context, id string) (*CodeRequest, error)
	CreateRequest(ctx context.Context, sponsorID, requesterID string, teamID *string, memberIDs []string, responses json.RawMessage) (*CodeRequest, error)
	ListRequests(ctx context.Context, filter, q string) ([]CodeRequest, error)
	CountRequests(ctx context.Context) (CodeRequestCounts, error)
	ApproveRequest(ctx context.Context, id, adminID, note string) (*CodeRequest, error)
	RejectRequest(ctx context.Context, id, adminID, note string) (*CodeRequest, error)
}

type JuryRepository interface {
	Import(ctx context.Context, rows []JuryTable, dryRun bool) (*JuryImport, error)
	Report(ctx context.Context) (*JuryReport, error)
	ForUser(ctx context.Context, userID string) ([]JuryTable, error)
}

type WalkInsRepository interface {
	State(ctx context.Context, userID string) (WalkInState, error)
	// Position returns a queued user's live FIFO spot and the number of people
	// still in the queue, or 0, 0 when the user isn't queued.
	Position(ctx context.Context, userID string) (position, length int, err error)
	Enqueue(ctx context.Context, userID string) (inserted bool, position int, err error)
	PromoteNext(ctx context.Context, count int, promotedBy string) ([]User, error)
	QueueDepth(ctx context.Context) (pending int, total int, err error)
	List(ctx context.Context) ([]WalkIn, error)
}

func NewStorage(db *sql.DB) Storage {
	settings := newSettingsStore(db)

	return Storage{
		Users:                  &UsersStore{db: db},
		Application:            &ApplicationsStore{db: db},
		Settings:               settings,
		Hackathon:              &HackathonStore{db: db, settings: settings},
		ApplicationReviews:     &ApplicationReviewsStore{db: db},
		Scans:                  &ScansStore{db: db},
		Schedule:               &ScheduleStore{db: db},
		ScheduleTags:           &ScheduleTagsStore{db: db},
		Sponsors:               &SponsorsStore{db: db},
		SponsorAccess:          &SponsorAccessStore{db: db},
		SponsorTeam:            &SponsorTeamStore{db: db},
		FAQs:                   &FAQsStore{db: db},
		HackerLinks:            &HackerLinksStore{db: db},
		ChatFacts:              &ChatFactsStore{db: db},
		ChatBlocks:             &ChatBlocksStore{db: db},
		ChatStarters:           &ChatStartersStore{db: db},
		PushSubscriptions:      &PushSubscriptionsStore{db: db},
		ScheduledNotifications: &ScheduledNotificationsStore{db: db},
		WalkIns:                &WalkInsStore{db: db},
		Referrals:              &ReferralsStore{db: db},
		DecisionReleases:       &DecisionReleasesStore{db: db},
		Directory:              &DirectoryStore{db: db},
		UserNotifications:      &UserNotificationsStore{db: db},
		EmailTemplates:         &EmailTemplatesStore{db: db},
		EmailSends:             &EmailSendsStore{db: db},
		Hardware:               &HardwareStore{db: db},
		Prints:                 &PrintsStore{db: db},
		Teams:                  &TeamsStore{db: db},
		Codes:                  &CodesStore{db: db},
		Jury:                   &JuryStore{db: db},
	}
}
