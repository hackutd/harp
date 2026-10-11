import { IconMail, IconUsersGroup } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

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

/** One-time thank-you, with confetti, the first time a sponsor signs in. */
export function SponsorWelcomeDialog() {
  const user = useUserStore((s) => s.user);
  const config = useSponsorApplicantsStore((s) => s.config);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  const [pending, setPending] = useState(() => !!user && !hasSeen(user.id));
  const [hackathonName, setHackathonName] = useState<string>();
  const fired = useRef(false);

  useEffect(() => {
    if (!pending) return;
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
  }, [pending, fetchConfig]);

  // Only real sponsors: a super admin previewing has no sponsor name.
  const open = pending && !!config?.sponsor_name && hackathonName !== undefined;

  useEffect(() => {
    if (!open || !user || fired.current) return;
    fired.current = true;
    markSeen(user.id);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void fireAcceptedConfetti();
    }
  }, [open, user]);

  if (!config) return null;

  const tier = config.sponsor_tier.trim();
  const hackathon = hackathonName || "the hackathon";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && setPending(false)}>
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
            Thank you, {config.sponsor_name}!
          </DialogTitle>
          <DialogDescription>
            Thank you for sponsoring {hackathon}. Your support makes the event
            possible. Here you can browse hackers who chose to share their
            profile with sponsors, download their resumes, and follow the event
            schedule.
          </DialogDescription>
        </DialogHeader>

        {/* How they got in, so nobody is surprised by who else can see
            their notes, or by a colleague being turned away. */}
        <AccessExplainer
          sponsorName={config.sponsor_name}
          email={config.access_email}
          domain={config.access_domain}
          expiresAt={config.expires_at}
        />
        <DialogFooter className="sm:justify-center">
          <Button onClick={() => setPending(false)}>Get started</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
