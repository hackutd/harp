import {
  IconArrowUpRight,
  IconChevronRight,
  IconMail,
  IconMessage,
  type TablerIcon,
} from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { CelebrationEffect } from "@/components/CelebrationEffect";
import { HackerPageLoader } from "@/components/HackerPageLoader";
import { getRequest } from "@/shared/lib/api";
import { parseDateOnly, startOfDay } from "@/shared/lib/datetime";
import { safeExternalURL } from "@/shared/lib/external-url";
import { hackerLinkIcon } from "@/shared/lib/hacker-link-icons";
import { useUserStore } from "@/shared/stores";
import type { Application, HackerLink, NotificationFeedItem } from "@/types";

import { SponsorCodeCards } from "../codes/components/SponsorCodeCards";
import { ApplicationStatusCards } from "../components/ApplicationStatusCards";
import { SkyCardStack } from "../components/SkyCardStack";
import { PILL_BASE, TONE_STYLES } from "../components/tones";
import { useDirectoryStore } from "../directory/store";
import { YourHardwareAndPrints } from "../hardware/components/YourHardwareAndPrints";
import { getNotificationFeed } from "../notifications/api";
import { NotificationRow } from "../notifications/components/NotificationRow";
import { isUnseen, notificationHref } from "../notifications/utils";
import { TeamInviteCards } from "../team/components/TeamInviteCards";
import type { HackathonConfig } from "./api";
import {
  fetchApplicationsEnabled,
  fetchHackathonConfig,
  fetchHackerLinks,
} from "./api";

interface ImportantDate {
  month: string;
  day: string;
  label: string;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Unconfigured dates are simply omitted rather than shown as placeholders.
// The priority deadline is an instant, so it lands on the hacker's local
// calendar day; the others are date-only settings.
function importantDates(config: HackathonConfig | null): ImportantDate[] {
  if (!config) return [];
  const priority = config.priority_deadline
    ? new Date(config.priority_deadline)
    : null;
  return [
    {
      date:
        priority && !Number.isNaN(priority.getTime())
          ? startOfDay(priority)
          : null,
      label: "Priority deadline",
    },
    { date: parseDateOnly(config.application_due_date), label: "App due" },
    { date: parseDateOnly(config.start_date), label: "Kickoff" },
  ]
    .flatMap(({ date, label }) => (date ? [{ date, label }] : []))
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map(({ date, label }) => ({
      month: MONTHS[date.getMonth()],
      day: String(date.getDate()).padStart(2, "0"),
      label,
    }));
}

interface QuickLink {
  label: string;
  icon: TablerIcon;
  href?: string;
  to?: string;
}

const QUICK_LINKS: Omit<QuickLink, "href">[] = [
  { label: "FAQ", icon: IconMessage, to: "/app/faq" },
  { label: "Contact", icon: IconMail },
];

// Pre-decision states for the neutral hackathon card. Once a decision exists
// the dashboard renders the shared status cards instead, so the decided
// branch here is just a fallback.
function dashboardStatus(application: Application | null): {
  label: string;
  color: string;
} {
  if (!application)
    return {
      label: "Not started",
      color: TONE_STYLES.info,
    };
  switch (application.status) {
    case "draft":
      return {
        label: "In progress",
        color: TONE_STYLES.info,
      };
    case "submitted":
      return {
        label: "Under review",
        color: TONE_STYLES.info,
      };
    default:
      return {
        label: "Decisions are out",
        color: "bg-tide text-white",
      };
  }
}

function completionPercent(application: Application | null): number {
  if (!application) return 0;
  if (application.status !== "draft") return 100;
  const fields = application.application_schema ?? [];
  if (fields.length === 0) return 0;
  const responses = application.responses ?? {};
  const filled = fields.filter((f) => {
    const value = responses[f.id];
    if (value == null) return false;
    if (typeof value === "string") return value.trim() !== "";
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }).length;
  return Math.round((filled / fields.length) * 100);
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  // Hackers who RSVPed before the directory existed (or on another device)
  // are taken there once for the welcome; it then marks itself seen.
  // Organizers find it themselves: their welcome isn't an RSVP thank-you.
  const directory = useDirectoryStore((s) => s.status);
  const hacker = useUserStore((s) => s.user?.role === "hacker");
  const superAdmin = useUserStore((s) => s.user?.role === "super_admin");
  const sendToDirectory = hacker && !!directory?.access && !directory.welcomed;
  useEffect(() => {
    if (sendToDirectory) navigate("/app/directory", { replace: true });
  }, [sendToDirectory, navigate]);
  const [application, setApplication] = useState<Application | null>(null);
  const isQueuedWalkIn = application?.walk_in_queue != null;
  const [feed, setFeed] = useState<NotificationFeedItem[]>([]);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [config, setConfig] = useState<HackathonConfig | null>(null);
  const [hackerLinks, setHackerLinks] = useState<HackerLink[]>([]);
  const [applicationsEnabled, setApplicationsEnabled] = useState<
    boolean | null
  >(null);
  // The card's copy and its call to action both depend on data that arrives
  // after mount, so the skeleton stays up until the first load settles —
  // otherwise a closed portal briefly renders "Continue" and a hacker can
  // click through to the wizard before the flag lands.
  const [loading, setLoading] = useState(true);

  // Grab the "justSubmitted" ID from navigation state then clear it
  // so back-navigation doesn't re-trigger the submit celebration.
  const justSubmittedId = (location.state as { justSubmitted?: string })
    ?.justSubmitted;
  useEffect(() => {
    if (justSubmittedId) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [justSubmittedId, navigate, location.pathname]);

  const hackathonName = config?.hackathon_name || "Hackathon";
  const contactEmail = config?.contact_email ?? "";

  // Desktop browsers with no registered mail handler make the mailto: link a
  // dead click, so also copy the address and confirm it. The href still fires
  // for anyone who does have a mail client.
  const handleCopyEmail = useCallback(async () => {
    if (!contactEmail) return;
    try {
      await navigator.clipboard.writeText(contactEmail);
      toast(`Copied ${contactEmail} to clipboard`);
    } catch {
      // Clipboard unavailable (insecure context or denied) — mailto: handles it
    }
  }, [contactEmail]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const [appRes, feedRes, configRes, enabledRes, linksRes] =
        await Promise.all([
          getRequest<Application>(
            "/applications/me",
            "application",
            controller.signal,
          ),
          getNotificationFeed(controller.signal),
          fetchHackathonConfig(controller.signal),
          fetchApplicationsEnabled(controller.signal),
          fetchHackerLinks(controller.signal),
        ]);
      if (controller.signal.aborted) return;
      if (appRes.status === 200 && appRes.data) {
        setApplication(appRes.data);
      }
      if (feedRes.status === 200 && feedRes.data) {
        setFeed(feedRes.data.notifications ?? []);
        setSeenAt(feedRes.data.seen_at);
      }
      if (configRes.status === 200 && configRes.data) {
        setConfig(configRes.data);
      }
      if (enabledRes.status === 200 && enabledRes.data) {
        setApplicationsEnabled(enabledRes.data.enabled);
      }
      if (linksRes.status === 200 && linksRes.data) {
        setHackerLinks(
          [...linksRes.data.hacker_links]
            .filter((l) => safeExternalURL(l.url))
            .sort((a, b) => a.display_order - b.display_order),
        );
      }
      setLoading(false);
    };
    load();
    return () => controller.abort();
  }, []);

  const refreshApplication = useCallback(async (signal?: AbortSignal) => {
    const response = await getRequest<Application>(
      "/applications/me",
      "application",
      signal,
    );
    if (signal?.aborted) return;
    if (response.status === 200 && response.data) {
      setApplication(response.data);
    }
  }, []);

  useEffect(() => {
    if (!isQueuedWalkIn) return;

    const controller = new AbortController();
    const interval = window.setInterval(() => {
      void refreshApplication(controller.signal);
    }, 30_000);

    return () => {
      window.clearInterval(interval);
      controller.abort();
    };
  }, [isQueuedWalkIn, refreshApplication]);

  const dates = importantDates(config);
  const firstName = application?.responses["first_name"];
  const greetingName =
    typeof firstName === "string" && firstName.trim()
      ? firstName.trim()
      : "Hacker";
  const percent = completionPercent(application);
  const isDraft = !application || application.status === "draft";
  // Decided applications skip the neutral hackathon card entirely and show
  // the shared status cards (decision, RSVP, travel) right on the dashboard.
  const decided =
    application != null &&
    application.status !== "draft" &&
    application.status !== "submitted";
  // Closing applications only changes the card for hackers who haven't
  // submitted yet — a submitted application keeps showing its review state.
  const applicationsClosed = applicationsEnabled === false && isDraft;
  const status = applicationsClosed
    ? {
        label: "Applications closed",
        color: "bg-ink/[0.03] text-ink/65",
      }
    : dashboardStatus(application);
  const statusSubtext = isDraft
    ? `Application ${percent}% complete`
    : application?.status === "submitted"
      ? "Your application is under review"
      : null;

  // Newest three from the feed; with none sent yet, one status row stands in.
  const notifications: {
    id?: string;
    title: string;
    body: string;
    href?: string | null;
    unseen?: boolean;
  }[] =
    feed.length > 0
      ? feed.slice(0, 3).map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          href: notificationHref(n),
          unseen: isUnseen(n, seenAt),
        }))
      : [
          application?.walk_in_queue
            ? {
                title: "You're in the walk-in queue",
                body: "We'll email you when it's your turn",
              }
            : applicationsClosed
              ? {
                  title: "Applications closed",
                  body: "The portal is not accepting submissions right now",
                }
              : application?.status === "draft"
                ? {
                    title: "Application progress saved",
                    body: "You can pick up where you left off",
                  }
                : application?.status === "submitted"
                  ? {
                      title: "Application under review",
                      body: "We'll email you when decisions are out",
                    }
                  : application
                    ? {
                        title: "Decisions are out",
                        body: "View your status to see your decision",
                        href: "/app/application",
                      }
                    : {
                        title: "Start your application",
                        body: `Applications for ${hackathonName} are open`,
                      },
        ];

  // Continues the route's Suspense fallback so the skeleton doesn't blink out
  // between the chunk resolving and the dashboard data arriving.
  if (loading) {
    return <HackerPageLoader />;
  }

  return (
    <div className="hacker-dashboard relative isolate mx-auto min-h-svh max-w-2xl p-5 text-ink md:max-w-5xl">
      {/* Submit celebration: fires when the user was just redirected from submit */}
      {application && justSubmittedId === application.id && (
        <CelebrationEffect id={application.id} type="submit" />
      )}

      <h1 className="mb-4 text-xl font-normal tracking-tight text-ink">
        Welcome back, {greetingName}
      </h1>

      <SkyCardStack>
        {/* Once a decision exists the dashboard shows the full status card
            cluster (decision, RSVP, travel) with its one-time celebration;
            before that it keeps the neutral hackathon card. */}
        {decided ? (
          <ApplicationStatusCards
            application={application}
            onRefreshWalkInQueue={refreshApplication}
          />
        ) : (
          <div className="hacker-application-card rounded-xl bg-surface p-5 text-ink">
            <span className={`${PILL_BASE} ${status.color}`}>
              {status.label}
            </span>
            <h2 className="mt-3 text-xl font-light tracking-tight">
              {hackathonName}
            </h2>
            {applicationsClosed ? (
              <p className="mt-1 text-sm font-light text-ink/75">
                The application portal is not currently accepting submissions.
                Please check back later.
                {application?.status === "draft" &&
                  " Your draft has been saved and will be here when applications reopen."}
                {contactEmail && (
                  <>
                    {" "}
                    If you believe this is a mistake, reach out to{" "}
                    <a
                      href={`mailto:${contactEmail}`}
                      onClick={handleCopyEmail}
                      className="text-ink underline underline-offset-2"
                    >
                      {contactEmail}
                    </a>
                    .
                  </>
                )}
              </p>
            ) : (
              <>
                {statusSubtext && (
                  <p className="mt-1 text-sm font-light text-ink/75">
                    {statusSubtext}
                  </p>
                )}
                {isDraft && (
                  <div className="mt-3 h-1 w-full rounded-full bg-ink/5">
                    <div
                      className="h-1 rounded-full bg-tide transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                )}
                <Link
                  to={isDraft ? "/app/apply" : "/app/application"}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-tide px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-tide-hover active:scale-[0.98]"
                >
                  {isDraft ? "Continue" : "View submission"}
                  <IconChevronRight className="size-4" strokeWidth={1.75} />
                </Link>
              </>
            )}
          </div>
        )}
        {/* Team invites wait here for an answer; sponsor codes appear once
            the hacker is checked in. */}
        {hacker && directory?.access && (
          <TeamInviteCards sky className="mt-4" />
        )}
        {(hacker || superAdmin) && <SponsorCodeCards />}
      </SkyCardStack>

      {/* Important dates */}
      <section className={dates.length > 0 ? "mt-5" : "hidden"}>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-base font-normal text-ink">Important dates</h2>
          <Link
            to="/app/schedule"
            className="bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_100%] bg-[length:0_1px] bg-no-repeat text-sm font-light text-ink/65 transition-[background-size,color] duration-300 ease-out hover:bg-[length:100%_1px] hover:text-ink motion-reduce:transition-none"
          >
            Schedule
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-4">
          {dates.map((d) => (
            <div
              key={d.label}
              className="rounded-lg bg-surface p-4 theme-light:border theme-light:border-ink/10"
            >
              <p className="text-xs font-medium text-(--portal-purple)">
                {d.month}
              </p>
              <p className="mt-1 text-2xl font-semibold text-ink">{d.day}</p>
              <p className="mt-1 text-xs font-light text-ink/55">{d.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Hardware and prints in motion; the hardware page opens with the
          directory. */}
      {directory?.access && <YourHardwareAndPrints />}

      {/* Notifications */}
      <section className="mt-5">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-base font-normal text-ink">Notifications</h2>
          <Link
            to="/app/notifications"
            className="bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_100%] bg-[length:0_1px] bg-no-repeat text-sm font-light text-ink/65 transition-[background-size,color] duration-300 ease-out hover:bg-[length:100%_1px] hover:text-ink motion-reduce:transition-none"
          >
            See all
          </Link>
        </div>
        {/* One card, rows split by hairlines */}
        <div className="divide-y divide-ink/10 overflow-hidden rounded-lg bg-surface theme-light:border theme-light:border-ink/10">
          {notifications.map((n) => (
            <NotificationRow
              key={n.id ?? n.title}
              href={n.href}
              unseen={n.unseen}
            >
              <p className="text-sm font-normal text-ink">{n.title}</p>
              <p className="mt-0.5 text-xs font-light text-ink/55">{n.body}</p>
            </NotificationRow>
          ))}
        </div>
      </section>
      {/* Important links */}
      <section className="mt-5">
        <h2 className="mb-2.5 text-base font-normal text-ink">
          Important links
        </h2>
        <div className="grid grid-cols-3 gap-4">
          {QUICK_LINKS.filter(
            ({ label }) => label !== "Contact" || contactEmail,
          ).map(({ label, icon: Icon, to }) => {
            const href =
              label === "Contact" ? `mailto:${contactEmail}` : undefined;
            const className =
              "flex flex-col items-start gap-2 rounded-lg bg-surface p-4 transition-colors hover:bg-surface-2 active:scale-[0.98] theme-light:border theme-light:border-ink/10";
            const content = (
              <>
                <Icon className="size-5 text-primary" strokeWidth={1.5} />
                <span className="text-sm font-normal text-ink">{label}</span>
              </>
            );
            return to ? (
              <Link key={label} to={to} className={className}>
                {content}
              </Link>
            ) : (
              <a
                key={label}
                href={href}
                onClick={
                  href?.startsWith("mailto:") ? handleCopyEmail : undefined
                }
                className={className}
              >
                {content}
              </a>
            );
          })}
          {hackerLinks.map((link) => {
            const Icon = hackerLinkIcon(link.icon);
            const className =
              "flex flex-col items-start gap-2 rounded-lg bg-surface p-4 transition-colors hover:bg-surface-2 active:scale-[0.98] theme-light:border theme-light:border-ink/10";
            const content = (
              <>
                <Icon className="size-5 text-primary" strokeWidth={1.5} />
                <span className="text-sm font-normal text-ink">
                  {link.label}
                </span>
              </>
            );
            // Notion pages open embedded in the portal; everything else is an
            // external site.
            return link.icon === "notion" ? (
              <Link
                key={link.id}
                to={`/app/notion/${link.id}`}
                className={className}
              >
                {content}
              </Link>
            ) : (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`relative ${className}`}
              >
                {content}
                <IconArrowUpRight
                  className="absolute top-3 right-3 size-4 text-ink/40"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
}
