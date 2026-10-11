import { IconMail, IconUsersGroup } from "@tabler/icons-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate, useSearchParams } from "react-router";

import { fireAcceptedConfetti } from "@/components/confetti";
import { Badge } from "@/components/ui/badge";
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
import { SponsorTour, type TourStep } from "./SponsorTour";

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

// Catch-all tiers that read oddly as "<tier> sponsor".
const UNRANKED_TIERS = new Set(["Other Sponsors", "Also Thanking"]);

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
    title: "Find the right people",
    body: "Filter by check-in, by what your team has viewed or starred, and by any field hackers shared. Search covers names, majors and skills.",
  },
  {
    target: '[data-tour="select"]',
    title: "Pick specific people",
    body: "Tick rows to build a selection. Exports and Grade then act on just those people instead of the whole list.",
    side: "right",
  },
  {
    target: '[data-tour="star"]',
    title: "Star your favourites",
    body: "Stars are shared with your team, and everyone you star lands in the Starred tab.",
    side: "right",
  },
  {
    target: '[data-tour="export"]',
    title: "Export CSV",
    body: "Downloads a spreadsheet of everyone in the list, or just your selection, with every field they shared.",
  },
  {
    target: '[data-tour="resumes"]',
    title: "Download resumes",
    body: "Downloads their resumes as one zip. A selection holds up to 200 people.",
  },
  {
    target: '[data-tour="grade"]',
    title: "Review one at a time",
    body: (
      <>
        Steps through each hacker&apos;s profile and resume. Press <Key>⌘K</Key>{" "}
        to mark them viewed, <Key>⌘J</Key> to star them, or <Key>⌘L</Key> to
        mark viewed and move on (Ctrl on Windows). Notes you leave there are
        shared with your team.
      </>
    ),
  },
  {
    target: 'a[href="/sponsor/starred"]',
    title: "Your shortlist",
    body: "Everyone your team starred, with the same exports and Grade.",
    side: "right",
  },
  {
    target: 'a[href="/sponsor/profile"]',
    title: "Need a refresher?",
    body: "Your profile has a link to take this tour again.",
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
  const [hackathonName, setHackathonName] = useState<string>();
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
        setHackathonName(res.data?.hackathon_name ?? "");
      }
    });
    return () => controller.abort();
  }, [wanted, fetchConfig]);

  const ready = !!config && hackathonName !== undefined;
  // Only real sponsors on their own: a super admin previewing has no sponsor
  // name, but can still replay it from the profile.
  const firstVisit = pending && ready && !!config.sponsor_name;
  const open = !touring && (firstVisit || (replay && ready));

  useEffect(() => {
    if (!firstVisit || !user || fired.current) return;
    fired.current = true;
    markSeen(user.id);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void fireAcceptedConfetti();
    }
  }, [firstVisit, user]);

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

  const tier = config.sponsor_tier.trim();
  const hackathon = hackathonName || "the hackathon";

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <SponsorLogo
              sponsorId={config.sponsor_id}
              className="mb-2 h-16 max-w-48"
            />
            {tier && !UNRANKED_TIERS.has(tier) && (
              <Badge variant="secondary">{tier} sponsor</Badge>
            )}
            <DialogTitle className="text-xl">
              {config.sponsor_name
                ? `Thank you, ${config.sponsor_name}!`
                : "Welcome to the sponsor portal"}
            </DialogTitle>
            <DialogDescription>
              Thank you for sponsoring {hackathon}. Your support makes the event
              possible. Here you can browse hackers who chose to share their
              profile with sponsors, download their resumes, and follow the
              event schedule.
            </DialogDescription>
          </DialogHeader>

          {/* How they got in, so nobody is surprised by who else can see
              their notes, or by a colleague being turned away. */}
          {config.sponsor_name && (
            <AccessExplainer
              sponsorName={config.sponsor_name}
              email={config.access_email}
              domain={config.access_domain}
              expiresAt={config.expires_at}
            />
          )}
          <DialogFooter className="sm:justify-center">
            <Button variant="ghost" onClick={close}>
              Skip
            </Button>
            <Button onClick={startTour}>Show me around</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {touring && <SponsorTour steps={TOUR_STEPS} onDone={endTour} />}
    </>
  );
}

function AccessExplainer({
  sponsorName,
  email,
  domain,
  expiresAt,
}: {
  sponsorName: string;
  email: string;
  domain: string;
  expiresAt: string | null;
}) {
  const until = expiresAt
    ? ` until ${new Date(expiresAt).toLocaleDateString()}`
    : "";
  const Icon = domain ? IconUsersGroup : IconMail;

  return (
    <div className="flex gap-3 rounded-lg border bg-muted/40 p-4 text-left text-sm">
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="space-y-2">
        {domain ? (
          <>
            <p className="font-medium">Shared with your whole team</p>
            <p className="text-muted-foreground">
              Anyone with an <span className="font-medium">@{domain}</span>{" "}
              email can sign in to {sponsorName}&apos;s portal{until}. Stars,
              viewed marks and notes are shared, so your team can split the list
              and see what colleagues thought of each hacker.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">Access tied to your email</p>
            <p className="text-muted-foreground">
              Only <span className="font-medium">{email}</span> can sign in to
              this portal{until}. If a colleague needs access too, ask the
              organizers to add them; anyone else they add for {sponsorName}{" "}
              will see your stars, viewed marks and notes.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
