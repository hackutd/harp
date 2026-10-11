import {
  IconArrowLeft,
  IconClipboardText,
  IconDownload,
  IconEye,
  IconFileZip,
  IconFilter,
  IconMail,
  IconNote,
  IconStar,
  IconUsersGroup,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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

type Step = "welcome" | "choose" | "export" | "review";

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
      {children}
    </kbd>
  );
}

interface Tip {
  icon: typeof IconFilter;
  title: string;
  body: ReactNode;
}

// The two ways to use the portal, each ending on the page it describes.
const PATHS: Record<
  "export" | "review",
  { title: string; description: string; tips: Tip[]; cta: string; to: string }
> = {
  export: {
    title: "Export what you need",
    description:
      "Take the list into your own tools. Every download covers whatever the applicants list shows.",
    tips: [
      {
        icon: IconFilter,
        title: "Narrow it down (optional)",
        body: "Use Filters and search to match the roles you're hiring for, or tick rows to pick specific people.",
      },
      {
        icon: IconDownload,
        title: "Export CSV",
        body: "A spreadsheet with one row per hacker and every field they chose to share.",
      },
      {
        icon: IconFileZip,
        title: "Download resumes",
        body: "A zip of their resumes. A ticked selection holds up to 200 people.",
      },
    ],
    cta: "Go to applicants",
    to: "/sponsor",
  },
  review: {
    title: "Review hackers one at a time",
    description:
      "Step through profiles and resumes like a recruiter's queue, and build a shortlist with your team.",
    tips: [
      {
        icon: IconClipboardText,
        title: "Press Grade",
        body: "On the applicants list, filter or tick the people you want, then press Grade. Arrow keys move between hackers.",
      },
      {
        icon: IconEye,
        title: "Mark who you've seen",
        body: (
          <>
            <Key>⌘K</Key> marks a hacker viewed and <Key>⌘L</Key> marks them
            viewed and moves on, so your team can split the list. On Windows,
            use Ctrl.
          </>
        ),
      },
      {
        icon: IconStar,
        title: "Star your favourites",
        body: (
          <>
            <Key>⌘J</Key> stars a hacker. The Starred tab is your team's
            shortlist, and you can export it any time.
          </>
        ),
      },
      {
        icon: IconNote,
        title: "Leave notes",
        body: "Your note on a hacker is shared with your team, and theirs show up next to it.",
      },
    ],
    cta: "Start reviewing",
    // Begin with the hackers nobody on the team has looked at yet.
    to: "/sponsor/grade?viewed=false",
  },
};

/**
 * First-sign-in walkthrough: a thank-you, then the two ways to use the
 * portal — export everything, or review here. Replayable from the profile.
 */
export function SponsorWelcomeDialog() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const replay = searchParams.has(WELCOME_PARAM);

  const user = useUserStore((s) => s.user);
  const config = useSponsorApplicantsStore((s) => s.config);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  const [pending, setPending] = useState(() => !!user && !hasSeen(user.id));
  const [step, setStep] = useState<Step>("welcome");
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
  const open = firstVisit || (replay && ready);

  useEffect(() => {
    if (!firstVisit || !user || fired.current) return;
    fired.current = true;
    markSeen(user.id);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void fireAcceptedConfetti();
    }
  }, [firstVisit, user]);

  if (!config) return null;

  const finish = (to?: string) => {
    setPending(false);
    setStep("welcome");
    if (to) {
      navigate(to);
    } else if (replay) {
      setSearchParams(
        (params) => {
          params.delete(WELCOME_PARAM);
          return params;
        },
        { replace: true },
      );
    }
  };

  const tier = config.sponsor_tier.trim();
  const hackathon = hackathonName || "the hackathon";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && finish()}>
      <DialogContent className="sm:max-w-lg">
        {step === "welcome" && (
          <>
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
                Thank you for sponsoring {hackathon}. Your support makes the
                event possible. Here you can browse hackers who chose to share
                their profile with sponsors, download their resumes, and follow
                the event schedule.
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
              <Button variant="ghost" onClick={() => finish()}>
                Skip
              </Button>
              <Button onClick={() => setStep("choose")}>Show me around</Button>
            </DialogFooter>
          </>
        )}

        {step === "choose" && (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">
                How would you like to use the portal?
              </DialogTitle>
              <DialogDescription>
                Pick whichever fits your team. You can switch any time.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <ChoiceCard
                icon={IconDownload}
                title="Export everything"
                body="Download a spreadsheet and a zip of resumes, then work in your own tools."
                onClick={() => setStep("export")}
              />
              <ChoiceCard
                icon={IconClipboardText}
                title="Review here"
                body="Step through hackers one at a time, star the ones you like, and leave notes for your team."
                onClick={() => setStep("review")}
              />
            </div>
            <DialogFooter className="sm:justify-start">
              <Button variant="ghost" onClick={() => setStep("welcome")}>
                <IconArrowLeft className="size-4" />
                Back
              </Button>
            </DialogFooter>
          </>
        )}

        {(step === "export" || step === "review") && (
          <PathStep
            path={PATHS[step]}
            onBack={() => setStep("choose")}
            onFinish={finish}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChoiceCard({
  icon: Icon,
  title,
  body,
  onClick,
}: {
  icon: typeof IconDownload;
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex gap-3 rounded-lg border p-4 text-left text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <span className="space-y-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

function PathStep({
  path,
  onBack,
  onFinish,
}: {
  path: (typeof PATHS)[keyof typeof PATHS];
  onBack: () => void;
  onFinish: (to: string) => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl">{path.title}</DialogTitle>
        <DialogDescription>{path.description}</DialogDescription>
      </DialogHeader>
      <ol className="space-y-4">
        {path.tips.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3 text-sm">
            <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="space-y-1">
              <p className="font-medium">{title}</p>
              <p className="leading-relaxed text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ol>
      <DialogFooter className="sm:justify-between">
        <Button variant="ghost" onClick={onBack}>
          <IconArrowLeft className="size-4" />
          Back
        </Button>
        <Button onClick={() => onFinish(path.to)}>{path.cta}</Button>
      </DialogFooter>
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
