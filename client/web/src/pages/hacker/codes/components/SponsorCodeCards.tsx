import { IconArrowUpRight, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { safeExternalURL } from "@/shared/lib/external-url";

import { pillClass } from "../../components/tones";
import type { CodePool } from "../api";
import { useCodesStore } from "../store";
import { codeStanding } from "../utils";
import { CodeRequestSheet } from "./CodeRequestSheet";

/** The code with a copy button, and where to redeem it. */
export function CodeBox({ pool }: { pool: CodePool }) {
  const link = safeExternalURL(pool.link_url);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pool.code ?? "");
      toast("Code copied");
    } catch {
      // Clipboard blocked: the code is on screen to copy by hand.
    }
  };
  return (
    <>
      <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-ink/[0.04] p-4">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-ink/55">
            {pool.per_team ? "Your team's code" : "Your code"}
          </p>
          <p className="mt-1 font-mono text-lg break-all text-ink select-all">
            {pool.code}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label="Copy code"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:bg-ink/5 hover:text-ink"
        >
          <IconCopy className="size-5" strokeWidth={1.5} />
        </button>
      </div>
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-sm font-normal text-ink underline underline-offset-2"
        >
          Redeem it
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
  const { load, claim } = useCodesStore.getState();
  const [requesting, setRequesting] = useState<CodePool | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (pools.length === 0) return null;

  return (
    <>
      {pools.map((pool) => {
        const standing = codeStanding(pool);
        const pending = pool.request?.status === "pending";
        return (
          <div
            key={pool.sponsor_id}
            className="hacker-application-card mt-4 rounded-xl bg-surface p-5 text-ink"
          >
            <div className="flex items-center justify-between gap-3">
              <span className={pillClass(standing.tone)}>{standing.label}</span>
              {pool.logo_url && (
                <img
                  src={pool.logo_url}
                  alt={pool.sponsor_name}
                  className="h-6 max-w-28 object-contain"
                />
              )}
            </div>
            <h2 className="mt-3 text-xl font-light tracking-tight">
              {pool.title || `${pool.sponsor_name} code`}
            </h2>
            {pool.description && (
              <p className="mt-1 text-sm font-light whitespace-pre-line text-ink/75">
                {pool.description}
              </p>
            )}

            {pool.code ? (
              <CodeBox pool={pool} />
            ) : pending ? (
              <p className="mt-3 text-sm font-light text-ink/75">
                Request sent. The organizers will review it, and{" "}
                {pool.per_team ? "your team" : "you"} will get a notification
                and an email with the code.
              </p>
            ) : (
              <>
                {pool.request?.status === "rejected" && (
                  <p className="mt-3 text-sm font-light text-ink/75">
                    Your last request wasn&apos;t approved
                    {pool.request.note ? `: ${pool.request.note}` : "."}
                  </p>
                )}
                <Button
                  disabled={!pool.available || busyId === pool.sponsor_id}
                  loading={busyId === pool.sponsor_id}
                  onClick={() =>
                    pool.needs_approval
                      ? setRequesting(pool)
                      : void claim(pool.sponsor_id)
                  }
                  className="mt-4 h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
                >
                  {!pool.available
                    ? "All codes have been claimed"
                    : pool.needs_approval
                      ? pool.request
                        ? "Request again"
                        : "Request a code"
                      : `Get my ${pool.sponsor_name} code`}
                </Button>
                {pool.per_team && pool.available && (
                  <p className="mt-2 text-xs font-light text-ink/55">
                    One code per team. Everyone on your team will see it.
                  </p>
                )}
              </>
            )}
          </div>
        );
      })}
      <CodeRequestSheet pool={requesting} onClose={() => setRequesting(null)} />
    </>
  );
}
