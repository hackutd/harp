import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, Outlet } from "react-router";

import { ErrorPage } from "@/components/ErrorPage";
import { HackerPageLoader } from "@/components/HackerPageLoader";
import { PageLoader } from "@/components/PageLoader";
// Auth pages stay eager (critical path)
import {
  AuthCallbackPage,
  AuthOAuthCallbackPage,
  AuthVerifyPage,
  LoginPage,
  SharedTicketPage,
} from "@/pages/public";
import {
  RequireAdmin,
  RequireAuth,
  RequireSponsor,
  RequireSuperAdmin,
} from "@/shared/auth";

// Lazy-loaded pages
const AdminLayout = lazy(() => import("@/layouts/AdminLayout"));
const ApplicantsPage = lazy(
  () => import("@/pages/admin/applicants/ApplicantsPage"),
);
const ReviewsPage = lazy(() => import("@/pages/admin/reviews/ReviewsPage"));
const SchedulePage = lazy(() => import("@/pages/admin/schedule/SchedulePage"));
const ScansPage = lazy(() => import("@/pages/admin/scans/ScansPage"));
const loadDashboardPage = () =>
  import("@/pages/hacker/dashboard/DashboardPage");
const DashboardPage = lazy(loadDashboardPage);
const ApplyPage = lazy(() => import("@/pages/hacker/apply/ApplyPage"));
const ApplicationDetailPage = lazy(
  () => import("@/pages/hacker/application/ApplicationDetailPage"),
);
const HackerRSVPPage = lazy(() => import("@/pages/hacker/rsvp/RSVPPage"));
const loadHackerDirectoryPage = () =>
  import("@/pages/hacker/directory/DirectoryPage");
const HackerDirectoryPage = lazy(loadHackerDirectoryPage);
const HackerDirectoryProfilePage = lazy(
  () => import("@/pages/hacker/directory/DirectoryProfilePage"),
);
const DirectoryBoothPage = lazy(
  () => import("@/pages/hacker/directory/BoothPage"),
);
const ConnectRedirect = lazy(
  () => import("@/pages/hacker/directory/ConnectRedirect"),
);
const HackerTravelRSVPPage = lazy(
  () => import("@/pages/hacker/travel-rsvp/TravelRSVPPage"),
);
const loadHackerScanPage = () => import("@/pages/hacker/scan/ScanPage");
const HackerScanPage = lazy(loadHackerScanPage);
const loadHackerSchedulePage = () =>
  import("@/pages/hacker/schedule/SchedulePage");
const HackerSchedulePage = lazy(loadHackerSchedulePage);
const loadHackerProfilePage = () =>
  import("@/pages/hacker/profile/ProfilePage");
const HackerProfilePage = lazy(loadHackerProfilePage);
const loadHackerNotificationsPage = () =>
  import("@/pages/hacker/notifications/NotificationsPage");
const HackerNotificationsPage = lazy(loadHackerNotificationsPage);
// The tab pages are fetched as soon as the layout is, so switching tabs never
// waits on a chunk behind the dashboard-shaped fallback.
const HackerLayout = lazy(() =>
  import("@/layouts/HackerLayout").then((module) => {
    for (const load of [
      loadDashboardPage,
      loadHackerDirectoryPage,
      loadHackerScanPage,
      loadHackerSchedulePage,
      loadHackerProfilePage,
      loadHackerNotificationsPage,
    ]) {
      // A miss here is retried by the route's own lazy load on navigation.
      load().catch(() => {});
    }
    return module;
  }),
);
const HackerFAQPage = lazy(() => import("@/pages/hacker/faq/FAQPage"));
const HackerHardwarePage = lazy(
  () => import("@/pages/hacker/hardware/HardwarePage"),
);
const HackerHardwareRequestsPage = lazy(
  () => import("@/pages/hacker/hardware/RequestsPage"),
);
const HackerNotionPage = lazy(() => import("@/pages/hacker/notion/NotionPage"));
const SuperAdminUserManagementPage = lazy(
  () => import("@/pages/superadmin/user-management/UserManagementPage"),
);
const SuperAdminFormsPage = lazy(
  () => import("@/pages/superadmin/forms/FormsPage"),
);
const SuperAdminGradingPage = lazy(
  () => import("@/pages/superadmin/reviews/grading/GradingPage"),
);
const SuperAdminScansPage = lazy(
  () => import("@/pages/superadmin/scans/ScansPage"),
);
const SuperAdminNotificationsPage = lazy(
  () => import("@/pages/superadmin/notifications/NotificationsPage"),
);
const SuperAdminEmailsPage = lazy(
  () => import("@/pages/superadmin/emails/EmailsPage"),
);
const SuperAdminHackerLinksPage = lazy(
  () => import("@/pages/superadmin/hacker-links/HackerLinksPage"),
);
const SuperAdminChatbotPage = lazy(
  () => import("@/pages/superadmin/chatbot/ChatbotPage"),
);
const SuperAdminReferralsPage = lazy(
  () => import("@/pages/superadmin/referrals/ReferralsPage"),
);
const SuperAdminSponsorPortalPage = lazy(
  () => import("@/pages/superadmin/sponsor-portal/SponsorPortalPage"),
);
const SponsorLayout = lazy(() => import("@/layouts/SponsorLayout"));
const SponsorApplicantsPage = lazy(
  () => import("@/pages/sponsor/applicants/SponsorApplicantsPage"),
);
const SponsorProfilePage = lazy(
  () => import("@/pages/sponsor/profile/SponsorProfilePage"),
);
const SponsorBoothQrPage = lazy(
  () => import("@/pages/sponsor/booth-qr/SponsorBoothQrPage"),
);
const SponsorGradePage = lazy(
  () => import("@/pages/sponsor/grade/SponsorGradePage"),
);
const SuperAdminWalkInQueuePage = lazy(
  () => import("@/pages/superadmin/walk-in-queue/WalkInQueuePage"),
);
const AdminGradingPage = lazy(
  () => import("@/pages/admin/reviews/grading/GradingPage"),
);
const SponsorsPage = lazy(() => import("@/pages/admin/sponsors/SponsorsPage"));
const FAQAdminPage = lazy(() => import("@/pages/admin/faq/FAQPage"));
const HardwareAdminPage = lazy(
  () => import("@/pages/admin/hardware/HardwarePage"),
);
const PrintsAdminPage = lazy(() => import("@/pages/admin/prints/PrintsPage"));
const TeamsAdminPage = lazy(() => import("@/pages/admin/teams/TeamsPage"));
const CodeRequestsAdminPage = lazy(
  () => import("@/pages/admin/code-requests/CodeRequestsPage"),
);
const SuperAdminCodesPage = lazy(
  () => import("@/pages/superadmin/codes/CodesPage"),
);
const SuperAdminHackathonsPage = lazy(
  () => import("@/pages/superadmin/hackathons/HackathonsPage"),
);
const SuperAdminJuryPage = lazy(
  () => import("@/pages/superadmin/jury/JuryPage"),
);

export const router = createBrowserRouter([
  {
    element: <Outlet />,
    errorElement: <ErrorPage />,
    children: [
      // Public routes
      {
        path: "/",
        element: <LoginPage />,
      },
      {
        path: "/auth/callback",
        element: <AuthCallbackPage />,
      },
      {
        path: "/auth/verify",
        element: <AuthVerifyPage />,
      },
      {
        path: "/auth/callback/google",
        element: <AuthOAuthCallbackPage />,
      },
      {
        path: "/ticket/:id",
        element: <SharedTicketPage />,
      },

      // Scanned connect codes: a person's QR and a sponsor booth's QR
      {
        path: "/u/:id",
        element: (
          <RequireAuth allowSponsor>
            <Suspense fallback={<HackerPageLoader fullscreen />}>
              <ConnectRedirect kind="user" />
            </Suspense>
          </RequireAuth>
        ),
      },
      {
        path: "/s/:id",
        element: (
          <RequireAuth allowSponsor>
            <Suspense fallback={<HackerPageLoader fullscreen />}>
              <ConnectRedirect kind="booth" />
            </Suspense>
          </RequireAuth>
        ),
      },

      // Hacker routes with shared layout (bottom nav mobile / sidebar desktop)
      {
        path: "/app",
        element: (
          <RequireAuth>
            <Suspense fallback={<HackerPageLoader fullscreen />}>
              <HackerLayout />
            </Suspense>
          </RequireAuth>
        ),
        children: [
          {
            index: true,
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <DashboardPage />
              </Suspense>
            ),
          },
          {
            path: "apply",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <ApplyPage />
              </Suspense>
            ),
          },
          // The standalone status page is gone — the dashboard shows the
          // status cards now. Redirect stale links/bookmarks.
          {
            path: "status",
            element: <Navigate to="/app" replace />,
          },
          {
            path: "status/application",
            element: <Navigate to="/app/application" replace />,
          },
          {
            path: "application",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <ApplicationDetailPage />
              </Suspense>
            ),
          },
          {
            path: "rsvp",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerRSVPPage />
              </Suspense>
            ),
          },
          {
            path: "directory",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerDirectoryPage />
              </Suspense>
            ),
          },
          {
            path: "hardware",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerHardwarePage />
              </Suspense>
            ),
          },
          {
            path: "hardware/requests",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerHardwareRequestsPage />
              </Suspense>
            ),
          },
          {
            path: "directory/me",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerDirectoryProfilePage />
              </Suspense>
            ),
          },
          {
            path: "directory/booth/:sponsorId",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <DirectoryBoothPage />
              </Suspense>
            ),
          },
          {
            path: "travel-rsvp",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerTravelRSVPPage />
              </Suspense>
            ),
          },
          {
            path: "scan",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerScanPage />
              </Suspense>
            ),
          },
          {
            path: "schedule",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerSchedulePage />
              </Suspense>
            ),
          },
          {
            path: "profile",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerProfilePage />
              </Suspense>
            ),
          },
          {
            path: "notifications",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerNotificationsPage />
              </Suspense>
            ),
          },
          {
            path: "faq",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerFAQPage />
              </Suspense>
            ),
          },
          {
            path: "notion/:linkId",
            element: (
              <Suspense fallback={<HackerPageLoader />}>
                <HackerNotionPage />
              </Suspense>
            ),
          },
        ],
      },

      // Admin routes with shared sidebar layout
      {
        path: "/admin",
        element: (
          <RequireAdmin>
            <Suspense fallback={<PageLoader fullscreen />}>
              <AdminLayout />
            </Suspense>
          </RequireAdmin>
        ),
        children: [
          {
            index: true,
            element: <Navigate to="/admin/applicants" replace />,
          },
          {
            // Old path, kept for bookmarks and shared links.
            path: "all-applicants",
            element: <Navigate to="/admin/applicants" replace />,
          },
          {
            path: "applicants",
            element: (
              <Suspense fallback={<PageLoader />}>
                <ApplicantsPage />
              </Suspense>
            ),
          },
          {
            path: "scans",
            element: (
              <Suspense fallback={<PageLoader />}>
                <ScansPage />
              </Suspense>
            ),
          },
          {
            path: "reviews",
            element: (
              <Suspense fallback={<PageLoader />}>
                <ReviewsPage />
              </Suspense>
            ),
          },
          {
            path: "reviews/grade",
            element: (
              <Suspense fallback={<PageLoader />}>
                <AdminGradingPage />
              </Suspense>
            ),
          },
          {
            path: "schedule",
            element: (
              <Suspense fallback={<PageLoader />}>
                <SchedulePage />
              </Suspense>
            ),
          },
          {
            path: "sponsors",
            element: (
              <Suspense fallback={<PageLoader />}>
                <SponsorsPage />
              </Suspense>
            ),
          },
          {
            path: "faq",
            element: (
              <Suspense fallback={<PageLoader />}>
                <FAQAdminPage />
              </Suspense>
            ),
          },
          {
            path: "hardware",
            element: (
              <Suspense fallback={<PageLoader />}>
                <HardwareAdminPage />
              </Suspense>
            ),
          },
          {
            path: "prints",
            element: (
              <Suspense fallback={<PageLoader />}>
                <PrintsAdminPage />
              </Suspense>
            ),
          },
          {
            path: "teams",
            element: (
              <Suspense fallback={<PageLoader />}>
                <TeamsAdminPage />
              </Suspense>
            ),
          },
          {
            path: "code-requests",
            element: (
              <Suspense fallback={<PageLoader />}>
                <CodeRequestsAdminPage />
              </Suspense>
            ),
          },
          {
            path: "sa/codes",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminCodesPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/hackathons",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminHackathonsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/jury",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminJuryPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          // Super Admin routes (nested under admin layout, guarded individually)
          {
            path: "sa/user-management",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminUserManagementPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/application",
            element: (
              <RequireSuperAdmin>
                <Navigate
                  to="/admin/sa/forms/application?tab=builder"
                  replace
                />
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/rsvp",
            element: (
              <RequireSuperAdmin>
                <Navigate to="/admin/sa/forms/rsvp?tab=builder" replace />
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/travel-rsvp",
            element: (
              <RequireSuperAdmin>
                <Navigate to="/admin/sa/forms/travel?tab=builder" replace />
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/forms",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminFormsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/forms/:formKey",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminFormsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            // Old path, kept for bookmarks and shared links.
            path: "sa/reviews",
            element: <Navigate to="/admin/applicants" replace />,
          },
          {
            path: "applicants/reviews/grade",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminGradingPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/scans",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminScansPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/notifications",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminNotificationsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/emails",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminEmailsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/hacker-links",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminHackerLinksPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/chatbot",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminChatbotPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/referrals",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminReferralsPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/sponsor-portal",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminSponsorPortalPage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
          {
            path: "sa/walk-in-queue",
            element: (
              <RequireSuperAdmin>
                <Suspense fallback={<PageLoader />}>
                  <SuperAdminWalkInQueuePage />
                </Suspense>
              </RequireSuperAdmin>
            ),
          },
        ],
      },

      // Sponsor portal: consented applicants, read-only
      {
        path: "/sponsor",
        element: (
          <RequireSponsor>
            <Suspense fallback={<PageLoader fullscreen />}>
              <SponsorLayout />
            </Suspense>
          </RequireSponsor>
        ),
        children: [
          {
            index: true,
            element: (
              <Suspense fallback={<PageLoader />}>
                <SponsorApplicantsPage key="all" />
              </Suspense>
            ),
          },
          {
            path: "starred",
            element: (
              <Suspense fallback={<PageLoader />}>
                {/* key: a fresh page (and selection) apart from Applicants */}
                <SponsorApplicantsPage key="starred" starredOnly />
              </Suspense>
            ),
          },
          // One applicant at a time, like the admin review grading page
          {
            path: "grade",
            element: (
              <Suspense fallback={<PageLoader />}>
                <SponsorGradePage />
              </Suspense>
            ),
          },
          // Same read-only schedule hackers see
          {
            path: "schedule",
            element: (
              <Suspense fallback={<PageLoader />}>
                <HackerSchedulePage />
              </Suspense>
            ),
          },
          // The same attendee directory hackers and organizers use
          {
            path: "directory",
            element: (
              <Suspense fallback={<PageLoader />}>
                <HackerDirectoryPage />
              </Suspense>
            ),
          },
          {
            path: "directory/me",
            element: (
              <Suspense fallback={<PageLoader />}>
                <HackerDirectoryProfilePage />
              </Suspense>
            ),
          },
          {
            path: "directory/booth/:sponsorId",
            element: (
              <Suspense fallback={<PageLoader />}>
                <DirectoryBoothPage />
              </Suspense>
            ),
          },
          // Their own person QR and the connect scanner, as hackers have
          {
            path: "scan",
            element: (
              <Suspense fallback={<PageLoader />}>
                <HackerScanPage />
              </Suspense>
            ),
          },
          {
            path: "booth-qr",
            element: (
              <Suspense fallback={<PageLoader />}>
                <SponsorBoothQrPage />
              </Suspense>
            ),
          },
          {
            path: "profile",
            element: (
              <Suspense fallback={<PageLoader />}>
                <SponsorProfilePage />
              </Suspense>
            ),
          },
        ],
      },
      {
        path: "*",
        element: <ErrorPage />,
      },
    ],
  },
]);
