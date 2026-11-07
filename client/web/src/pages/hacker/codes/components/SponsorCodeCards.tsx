import {
  IconArrowUpRight,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconGift,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { safeExternalURL } from "@/shared/lib/external-url";

import { pillClass } from "../../components/tones";
import { useTeamStore } from "../../team/store";
import type { CodePool } from "../api";
import { useCodesStore } from "../store";
import { codeStanding } from "../utils";
import { CodeRequestSheet } from "./CodeRequestSheet";

/** The code with a copy button, and where to redeem it. */
export function CodeBox({ pool }: { pool: CodePool }) {
  const [revealed, setRevealed] = useState(false);
  const link = safeExternalURL(pool.link_url);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pool.code ?? "");
      toast("Code copied");
    } catch {
      toast.error("Couldn't copy code. Hold the eye icon to view it.");
    }
  };
  return (
    <>
      <p className="mt-2 text-[11px] font-medium text-ink/55">
        {pool.per_team ? "Your team's code" : "Your code"}
      </p>
      <div className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-ink/[0.04] px-3 py-1">
        <div className="min-w-0">
          <p className="font-mono text-sm break-all text-ink select-none">
            {revealed ? pool.code : "••••••••••••"}
          </p>
        </div>
        <div className="-mr-2 flex shrink-0 -space-x-2 items-center">
          <button
            type="button"
            aria-label="Hold to show code"
            title="Hold to show code"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setRevealed(true);
            }}
            onPointerUp={() => setRevealed(false)}
            onPointerCancel={() => setRevealed(false)}
            onPointerLeave={() => setRevealed(false)}
            onLostPointerCapture={() => setRevealed(false)}
            onBlur={() => setRevealed(false)}
            onKeyDown={(event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                setRevealed(true);
              }
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                setRevealed(false);
              }
            }}
            onContextMenu={(event) => event.preventDefault()}
            className="flex size-10 touch-none items-center justify-center rounded-full text-ink/65 transition-colors select-none hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/50"
          >
            {revealed ? (
              <IconEyeOff className="size-4" strokeWidth={1.5} />
            ) : (
              <IconEye className="size-4" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            aria-label="Copy code"
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:bg-ink/5 hover:text-ink"
          >
            <IconCopy className="size-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="group/redeem mt-2 inline-flex items-center gap-1.5 text-sm font-normal text-ink"
        >
          <IconGift className="size-4" strokeWidth={1.5} />
          <span className="relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-300 after:ease-out group-hover/redeem:after:scale-x-100 group-focus-visible/redeem:after:scale-x-100 motion-reduce:after:transition-none">
            Redeem it
          </span>
          <IconArrowUpRight className="size-4" strokeWidth={1.5} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
    </>
  );
}

/**
 * A card per sponsor code pool on the dashboard: claim at once, or send the
 * request form and wait for the organizers. Shown once the hacker is
 * checked in (the server sends nothing before).
 */
export function SponsorCodeCards() {
  const pools = useCodesStore((s) => s.pools);
  const busyId = useCodesStore((s) => s.busyId);
  const preview = useCodesStore((s) => s.preview);
  const open = useCodesStore((s) => s.open);
  const { load, claim } = useCodesStore.getState();
  const [requesting, setRequesting] = useState<CodePool | null>(null);
  const [confirmingTeam, setConfirmingTeam] = useState<CodePool | null>(null);
  const noTeam = useTeamStore((s) => !!s.data && !s.data.team);

  const beginRequest = (pool: CodePool) => {
    if (preview || !open) return;
    if (pool.needs_approval) setRequesting(pool);
    else void claim(pool.sponsor_id);
  };

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (pools.length === 0) return null;

  return (
    <>
      {pools.map((pool) => {
        const standing = preview
          ? { label: "Preview", tone: "neutral" as const }
          : codeStanding(pool, open);
        const pending = pool.request?.status === "pending";
        return (
          <div
            key={pool.sponsor_id}
            className="hacker-application-card mt-3 rounded-xl bg-surface p-5 text-ink"
          >
            <div className="flex items-center justify-between gap-3">
              <span className={pillClass(standing.tone)}>{standing.label}</span>
              {pool.logo_url && (
                <span className="relative top-1 isolate flex min-h-7 items-center justify-center before:absolute before:-inset-1 before:-z-10 before:rounded-full before:bg-white/40 before:blur-md">
                  <img
                    src={pool.logo_url}
                    alt={pool.sponsor_name}
                    className="h-6 max-w-28 object-contain"
                  />
                </span>
              )}
            </div>
            <h2 className="mt-2 text-xl font-light tracking-tight">
              {pool.title || `${pool.sponsor_name} code`}
            </h2>
            {pool.description && (
              <p className="mt-1 text-sm font-light whitespace-pre-line text-ink/75">
                {pool.description}
              </p>
            )}

            {pool.code && !preview ? (
              <CodeBox pool={pool} />
            ) : pending && !preview ? (
              <p className="mt-3 text-sm font-light text-ink/75">
                Request sent. The organizers will review it, and{" "}
                {pool.per_team ? "your team" : "you"} will get a notification
                and an email with the code.
              </p>
            ) : (
              <>
                {!preview && pool.request?.status === "rejected" && (
                  <p className="mt-3 text-sm font-light text-ink/75">
                    Your last request wasn&apos;t approved
                    {pool.request.note ? `: ${pool.request.note}` : "."}
                  </p>
                )}
                <Button
                  disabled={
                    preview ||
                    !open ||
                    !pool.available ||
                    busyId === pool.sponsor_id
                  }
                  loading={busyId === pool.sponsor_id}
                  onClick={() => {
                    if (preview || !open) return;
                    if (pool.per_team) setConfirmingTeam(pool);
                    else beginRequest(pool);
                  }}
                  className="mt-3 h-11 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
                >
                  {!open && !preview
                    ? "Available when hacking starts"
                    : !pool.available
                      ? "All codes have been claimed"
                      : pool.needs_approval
                        ? pool.request
                          ? "Request again"
                          : "Request a code"
                        : `Get my ${pool.sponsor_name} code`}
                </Button>
                {preview && (
                  <p className="mt-2 text-xs font-light text-ink/55">
                    Reference only. Super admins cannot claim or request codes.
                    {!open &&
                      " Hackers see “Available when hacking starts” until codes are opened on the Codes page."}
                  </p>
                )}
                {pool.per_team && pool.available && (open || preview) && (
                  <p className="mt-2 text-xs font-light text-ink/55">
                    One code per team. Everyone on your team will see it.
                  </p>
                )}
              </>
            )}
          </div>
        );
      })}
      <AlertDialog
        open={confirmingTeam !== null}
        onOpenChange={(open) => !open && setConfirmingTeam(null)}
      >
        <AlertDialogContent className="rounded-xl border-ink/10 bg-surface text-ink">
          {/* A per-team code needs a team, made on the profile. */}
          {noTeam ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-light tracking-tight">
                  Create your team first
                </AlertDialogTitle>
                <AlertDialogDescription className="font-light text-ink/65">
                  <strong className="font-bold text-black theme-dark:text-white">
                    Only one {confirmingTeam?.sponsor_name} code is available
                    per team
                  </strong>
                  , shared by all teammates. Create your team, then invite
                  everyone before requesting it.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-3">
                <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5 theme-dark:border-transparent theme-dark:bg-transparent theme-dark:text-ink theme-dark:shadow-none theme-dark:hover:text-ink">
                  Not now
                </AlertDialogCancel>
                <AlertDialogAction
                  asChild
                  className="h-11 rounded-full bg-tide px-6 font-normal text-white hover:bg-tide-hover"
                >
                  <Link to="/app/profile?createTeam=1">Create team</Link>
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-light tracking-tight">
                  Is your team ready?
                </AlertDialogTitle>
                <AlertDialogDescription className="font-light text-ink/65">
                  Make sure everyone on your team has joined before requesting a{" "}
                  {confirmingTeam?.sponsor_name} code.{" "}
                  <strong className="font-bold text-black theme-dark:text-white">
                    Only one code is available per team
                  </strong>
                  , shared by all teammates.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-3">
                <AlertDialogCancel
                  asChild
                  className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5 theme-dark:border-transparent theme-dark:bg-transparent theme-dark:text-ink theme-dark:shadow-none theme-dark:hover:text-ink"
                >
                  <Link to="/app/profile?editTeam=1#team">Edit My Team</Link>
                </AlertDialogCancel>
                <AlertDialogAction
                  disabled={
                    !confirmingTeam || busyId === confirmingTeam.sponsor_id
                  }
                  onClick={() => {
                    if (!confirmingTeam) return;
                    const pool = pools.find(
                      (p) => p.sponsor_id === confirmingTeam.sponsor_id,
                    );
                    setConfirmingTeam(null);
                    if (
                      pool?.available &&
                      !pool.code &&
                      pool.request?.status !== "pending"
                    ) {
                      beginRequest(pool);
                    }
                  }}
                  className="h-11 rounded-full bg-tide px-6 font-normal text-white hover:bg-tide-hover"
                >
                  Yes
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
      <CodeRequestSheet pool={requesting} onClose={() => setRequesting(null)} />
    </>
  );
}
