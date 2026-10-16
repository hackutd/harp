import { IconMail, IconUsersGroup } from "@tabler/icons-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate, useSearchParams } from "react-router";

import { fireAcceptedConfetti, PARTY_COLORS } from "@/components/confetti";
import { SponsorTierBadge } from "@/components/SponsorTierBadge";
import { SpotlightTour, type TourStep } from "@/components/SpotlightTour";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchHackathonConfig } from "@/pages/hacker/dashboard/api";
import { useUserStore } from "@/shared/stores";

import { SponsorLogo } from "../_shared/SponsorLogo";
import { useSponsorApplicantsStore } from "../applicants/store";

// shortcut: "first login" is remembered per browser, so a sponsor on a new
// device sees it again; move to a server-side flag if that matters.
const storageKey = (userId: string) => `harp-sponsor-welcome:${userId}`;

// Any sponsor page with this query param replays the walkthrough (the
// profile links to it).
const WELCOME_PARAM = "welcome";

function hasSeen(userId: string): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) === "true";
  } catch {
    return false;
  }
}

function markSeen(userId: string): void {
  try {
    localStorage.setItem(storageKey(userId), "true");
  } catch {
    // localStorage unavailable — it will show again next time
  }
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
      {children}
    </kbd>
  );
}

// Stops on the Applicants page (its `data-tour` attributes) and the sidebar.
const TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="filters"]',
    title: "Filter and search",
    body: "Narrow by status, check-in, viewed, starred, or any field hackers shared.",
  },
  {
    target: '[data-tour="select"]',
    title: "Select",
    body: "Tick rows to export or grade just those people.",
    side: "right",
  },
  {
    target: '[data-tour="star"]',
    title: "Star",
    body: "Stars are shared with your team.",
    side: "right",
  },
  {
    target: '[data-tour="export"]',
    title: "Export CSV",
    body: "A spreadsheet of the list, or of your selection.",
  },
  {
    target: '[data-tour="resumes"]',
    title: "Download resumes",
    body: "Zips of their resumes, 200 at a time, with a tally of which parts you have.",
  },
  {
    target: '[data-tour="grade"]',
    title: "Grade",
    body: (
      <>
        Review hackers one by one: <Key>⌘K</Key> viewed, <Key>⌘J</Key> star,{" "}
        <Key>⌘L</Key> viewed and next.
      </>
    ),
  },
  {
    target: 'a[href="/sponsor/starred"]',
    title: "Starred",
    body: "Your team's shortlist.",
    side: "right",
  },
  {
    target: 'a[href="/sponsor/profile"]',
    title: "Profile",
    body: "Take this tour again from here.",
    side: "right",
  },
];

/**
 * First-sign-in welcome: a thank-you, then an optional tour of the Applicants
 * page's controls. Replayable from the profile.
 */
export function SponsorWelcomeDialog() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const replay = searchParams.has(WELCOME_PARAM);

  const user = useUserStore((s) => s.user);
  const config = useSponsorApplicantsStore((s) => s.config);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  const [pending, setPending] = useState(() => !!user && !hasSeen(user.id));
  const [touring, setTouring] = useState(false);
  // Undefined until /hackathon-config answers.
  const [hackathon, setHackathon] = useState<{
    name: string;
    contactEmail: string;
  }>();
  const fired = useRef(false);
  const wanted = pending || replay;

  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    if (!useSponsorApplicantsStore.getState().config) {
      void fetchConfig(controller.signal);
    }
    void fetchHackathonConfig(controller.signal).then((res) => {
      if (!controller.signal.aborted) {
        setHackathon({
          name: res.data?.hackathon_name ?? "",
          contactEmail: res.data?.contact_email ?? "",
        });
      }
    });
    return () => controller.abort();
  }, [wanted, fetchConfig]);

  const ready = !!config && hackathon !== undefined;
  // Only real sponsors on their own: a super admin previewing has no sponsor
  // name, but can still replay it from the profile.
  const firstVisit = pending && ready && !!config.sponsor_name;
  const open = !touring && (firstVisit || (replay && ready));

  // Confetti each time the welcome opens, replays included.
  useEffect(() => {
    if (!open) {
      fired.current = false;
      return;
    }
    if (fired.current) return;
    fired.current = true;
    if (firstVisit && user) markSeen(user.id);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void fireAcceptedConfetti(PARTY_COLORS);
    }
  }, [open, firstVisit, user]);

  const endTour = useCallback(() => setTouring(false), []);

  if (!config) return null;

  const close = () => {
    setPending(false);
    if (replay) {
      setSearchParams(
        (params) => {
          params.delete(WELCOME_PARAM);
          return params;
        },
        { replace: true },
      );
    }
  };

  // The tour points at the Applicants page, so it runs there.
  const startTour = () => {
    setPending(false);
    setTouring(true);
    navigate("/sponsor", { replace: true });
  };

  const hackathonName = hackathon?.name || "the hackathon";
  // Title and Platinum get on-site interviews by tier; anyone else by offer.
  const tier = config.sponsor_tier.trim();
  const onsiteOpener = /^(title|platinum)$/i.test(tier)
    ? `As a ${tier} sponsor, you`
    : "You";
  const contactEmail = hackathon?.contactEmail;

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="items-center text-center sm:text-center">
            {/* The logo's square, which holds its glow; gone with no logo. */}
            <div className="relative isolate mb-2 overflow-hidden rounded-xl p-3 empty:hidden">
              <SponsorLogo
                sponsorId={config.sponsor_id}
                className="h-20 max-w-60"
                glow
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <SponsorTierBadge tier={config.sponsor_tier} />
            </div>
            <DialogTitle className="text-xl">
              {config.sponsor_name
                ? `Thank you, ${config.sponsor_name}!`
                : "Welcome to the sponsor portal"}
            </DialogTitle>
            <DialogDescription>
              Thanks for sponsoring{" "}
              <span className="font-semibold text-foreground">
                {hackathonName}
              </span>
              . Browse the hackers who opted in and download their resumes.
            </DialogDescription>
          </DialogHeader>

          {/* How they got in, so nobody is surprised by who else can see
              their notes, or by a colleague being turned away. */}
          {config.sponsor_name && (
            <AccessExplainer
              email={config.access_email}
              domain={config.access_domain}
              expiresAt={config.expires_at}
            />
          )}
          {config.sponsor_name &&
            (config.onsite_interviews ? (
              <p className="text-center text-sm text-foreground">
                {onsiteOpener} can interview on site. Tick{" "}
                <span className="font-semibold">
                  On-site interviews interest
                </span>{" "}
                to find candidates who want one.
              </p>
            ) : (
              <p className="text-center text-sm text-muted-foreground">
                On-site interviews are only for Title and Platinum sponsors, or
                by special offer, so they aren&apos;t part of your sponsorship.
              </p>
            ))}
          {contactEmail && (
            <p className="text-center text-sm text-muted-foreground">
              Something not working? Email us at{" "}
              <a
                href={`mailto:${contactEmail}`}
                // Underline grows from the left on hover, like the login page's links.
                className="relative font-medium text-foreground after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-300 hover:after:scale-x-100 focus-visible:after:scale-x-100 motion-reduce:after:transition-none"
              >
                {contactEmail}
              </a>
              .
            </p>
          )}
          {/* No tour on phones: it points at desktop-only controls. */}
          <DialogFooter className="sm:justify-center">
            <Button variant="ghost" onClick={close} className="max-md:hidden">
              Skip
            </Button>
            <Button onClick={startTour} className="max-md:hidden">
              Show me around
            </Button>
            <Button onClick={close} className="md:hidden">
              Get started
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {touring && <SpotlightTour steps={TOUR_STEPS} onDone={endTour} />}
    </>
  );
}

function AccessExplainer({
  email,
  domain,
  expiresAt,
}: {
  email: string;
  domain: string;
  expiresAt: string | null;
}) {
  const until = expiresAt
    ? ` until ${new Date(expiresAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })}`
    : "";
  const Icon = domain ? IconUsersGroup : IconMail;

  return (
    // The sidebar's grey: hacker-card-surfaces is the scope that sets it in
    // dark, and the light sidebar paints --admin-panel.
    <div className="hacker-card-surfaces flex items-start gap-3 rounded-sm border px-4 py-3 text-left text-sm text-muted-foreground theme-dark:bg-(--color-surface) theme-light:bg-(--admin-panel)">
      <Icon className="mt-0.5 size-4 shrink-0" />
      {domain ? (
        <p>
          Anyone with an{" "}
          <span className="font-medium text-foreground">@{domain}</span> email
          can sign in{until}. Stars and notes are shared with your team.
        </p>
      ) : (
        <p>
          Only <span className="font-medium text-foreground">{email}</span> can
          sign in{until}. Ask the organizers to add colleagues.
        </p>
      )}
    </div>
  );
}
