import {
  IconBrandDiscord,
  IconCheck,
  IconCopy,
  IconLock,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { fireAcceptedConfetti, PARTY_COLORS } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { errorAlert } from "@/shared/lib/api";
import { cn } from "@/shared/lib/utils";

import {
  acceptConnection,
  connectWith,
  declineConnection,
  removeConnection,
  setMemberHidden,
} from "../api";
import {
  contactType,
  FIELD_CLASS,
  ICEBREAKER_QUESTIONS,
  teammatesLabel,
} from "../constants";
import { useDirectoryStore } from "../store";
import type { DirectoryContact, DirectoryMember } from "../types";
import { memberName, useDirectoryBase } from "../utils";
import { Polaroid } from "./Polaroid";

interface MemberDialogProps {
  member: DirectoryMember | null;
  onOpenChange: (open: boolean) => void;
  isSelf: boolean;
  /** An organizer looking at a hacker's or sponsor's card: they can hide it. */
  canModerate: boolean;
  /** Why you can't send requests yet, if you can't. */
  connectBlock: "hidden" | "incomplete" | null;
}

const CHIP =
  "rounded-full border border-ink/15 bg-ink/5 px-3 py-1 text-xs text-ink/85";
const SECTION_LABEL = "text-xs font-light text-ink/55";

// Phone numbers aren't links: they're copied instead.
function contactHref(c: DirectoryContact): string | undefined {
  if (c.type === "instagram")
    return `https://instagram.com/${c.value.replace(/^@/, "")}`;
  if (/^https?:\/\//i.test(c.value)) return c.value;
  if (c.type === "linkedin") return `https://${c.value.replace(/^\/+/, "")}`;
  return undefined;
}

function ReachRow({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: string;
  href?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copied`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select the text instead.");
    }
  };

  const body = (
    <>
      <Icon className="size-5 shrink-0 text-ink" strokeWidth={1.5} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-ink/55">{label}</span>
        <span className="block truncate text-sm text-ink select-text">
          {value}
        </span>
      </span>
    </>
  );
  const cls = "flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 pl-4";
  return (
    <div className="flex items-center pr-1">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className={`${cls} transition-colors hover:text-ink/85`}
        >
          {body}
        </a>
      ) : (
        <div className={cls}>{body}</div>
      )}
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copy ${label}`}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:bg-surface-2 hover:text-ink"
      >
        {copied ? (
          <IconCheck className="size-4" strokeWidth={1.75} />
        ) : (
          <IconCopy className="size-4" strokeWidth={1.5} />
        )}
      </button>
    </div>
  );
}

export function MemberDialog({
  member,
  onOpenChange,
  isSelf,
  canModerate,
  connectBlock,
}: MemberDialogProps) {
  const base = useDirectoryBase();
  const replaceMember = useDirectoryStore((s) => s.replaceMember);
  const dropConnection = useDirectoryStore((s) => s.dropConnection);
  const fetchStatus = useDirectoryStore((s) => s.fetchStatus);
  const fetchMembers = useDirectoryStore((s) => s.fetchMembers);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (!member) return null;
  const name = memberName(member);
  const conn = member.connection;
  const question = member.icebreaker_question
    ? (ICEBREAKER_QUESTIONS[member.icebreaker_question] ?? null)
    : null;
  const revealed = isSelf || conn?.status === "accepted";

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    try {
      if (await action()) void fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const celebrateConnection = () => {
    void fireAcceptedConfetti(PARTY_COLORS);
    toast.success(`You're connected with ${name}!`);
  };

  const handleConnect = () =>
    run(async () => {
      const res = await connectWith(member.user_id, note.trim());
      if (res.status !== 200 || !res.data) {
        errorAlert(res);
        return false;
      }
      replaceMember(res.data);
      setNote("");
      // If they'd already asked you, connecting accepts on the spot.
      if (res.data.connection?.status === "accepted") celebrateConnection();
      else toast.success(`Request sent to ${name}`);
      return true;
    });

  const handleAccept = () =>
    run(async () => {
      if (!conn) return false;
      const res = await acceptConnection(conn.id);
      if (res.status !== 200 || !res.data) {
        errorAlert(res);
        return false;
      }
      replaceMember(res.data);
      celebrateConnection();
      return true;
    });

  const handleDecline = () =>
    run(async () => {
      if (!conn) return false;
      const res = await declineConnection(conn.id);
      if (res.status !== 204 && res.status !== 200) {
        errorAlert(res);
        return false;
      }
      dropConnection(member.user_id);
      return true;
    });

  const handleRemove = () =>
    run(async () => {
      if (!conn) return false;
      const res = await removeConnection(conn.id);
      if (res.status !== 204 && res.status !== 200) {
        errorAlert(res);
        return false;
      }
      dropConnection(member.user_id);
      return true;
    });

  const handleHidden = () =>
    run(async () => {
      const res = await setMemberHidden(member.user_id, !member.hidden);
      if (res.status !== 204 && res.status !== 200) {
        errorAlert(res);
        return false;
      }
      toast.success(
        member.hidden ? `${name} is visible again` : `${name} is hidden`,
      );
      void fetchMembers();
      return false;
    });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] max-w-4xl overflow-y-auto rounded-xl p-5 sm:max-w-4xl sm:p-8">
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <DialogDescription className="sr-only">
          {name}&apos;s directory card
        </DialogDescription>

        {/* Photo on the left, everything about them on the right; stacked on phones. */}
        <div className="grid gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:gap-8">
          <div className="space-y-3">
            <Polaroid
              member={member}
              size="full"
              className="mx-auto w-full max-w-72 md:max-w-none"
            />
            {canModerate && member.hidden && (
              <p className="text-center text-xs text-ink/65">
                Hidden from the directory by an organizer.
              </p>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            {question && member.icebreaker_answer && (
              <section>
                <p className={SECTION_LABEL}>{question}</p>
                <p className="mt-1 text-sm font-light text-ink">
                  {member.icebreaker_answer}
                </p>
              </section>
            )}

            {member.skills.length > 0 && (
              <section>
                <p className={SECTION_LABEL}>Strongest skills</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {member.skills.map((s) => (
                    <span key={s} className={CHIP}>
                      {s}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {member.teammates_wanted != null && (
              <section>
                <p className={SECTION_LABEL}>Team</p>
                <p className="mt-1 text-sm font-light text-ink">
                  {teammatesLabel(member.teammates_wanted)}
                </p>
              </section>
            )}

            {member.interests.length > 0 && (
              <section>
                <p className={SECTION_LABEL}>Interests</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {member.interests.map((s) => (
                    <span key={s} className={CHIP}>
                      {s}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section>
              <p className={SECTION_LABEL}>
                How to reach {isSelf ? "you" : name}
              </p>
              {revealed ? (
                <div className="mt-2 divide-y divide-ink/10 overflow-hidden rounded-lg border border-ink/10 bg-surface">
                  {member.discord && (
                    <ReachRow
                      icon={IconBrandDiscord}
                      label="Discord"
                      value={member.discord}
                    />
                  )}
                  {member.contacts.map((c, i) => {
                    const type = contactType(c.type);
                    return (
                      <ReachRow
                        key={i}
                        icon={type.icon}
                        label={
                          c.type === "other"
                            ? c.label || type.label
                            : type.label
                        }
                        value={c.value}
                        href={contactHref(c)}
                      />
                    );
                  })}
                  {!member.discord && member.contacts.length === 0 && (
                    <p className="px-4 py-3 text-sm font-light text-ink/65">
                      Nothing here yet.
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm font-light text-ink/65">
                  <IconLock className="size-4 shrink-0" strokeWidth={1.5} />
                  {/* Sponsors lead with LinkedIn; Discord is optional for them. */}
                  {member.role === "sponsor"
                    ? "Connect to see their contacts."
                    : "Connect to see their Discord and contacts."}
                </p>
              )}
            </section>

            {conn?.note && !conn.outgoing && conn.status === "pending" && (
              <blockquote className="rounded-lg border border-ink/10 bg-surface px-4 py-3 text-sm font-light text-ink/85">
                &ldquo;{conn.note}&rdquo;
              </blockquote>
            )}

            <div className="flex flex-col gap-2">
              {isSelf ? (
                <Button
                  asChild
                  className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover"
                >
                  <Link to={`${base}/me`}>Edit my profile</Link>
                </Button>
              ) : !conn ? (
                !connectBlock ? (
                  <>
                    <Textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value.slice(0, 200))}
                      placeholder={`Add a note for ${name} (optional)`}
                      aria-label="Note"
                      rows={2}
                      className={cn(FIELD_CLASS, "resize-none")}
                    />
                    <Button
                      className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover"
                      loading={busy}
                      onClick={() => void handleConnect()}
                    >
                      Connect
                    </Button>
                  </>
                ) : (
                  <p className="text-center text-sm font-light text-ink/65">
                    <Link
                      to={`${base}/me`}
                      className="text-ice underline-offset-4 hover:underline"
                    >
                      {connectBlock === "hidden"
                        ? "Show your card in the directory"
                        : "Add a photo and display name"}
                    </Link>{" "}
                    to start connecting.
                  </p>
                )
              ) : conn.status === "accepted" ? (
                <Button
                  variant="ghost"
                  className="h-11 rounded-full text-red-400 hover:bg-red-400/10 hover:text-red-400"
                  loading={busy}
                  onClick={() => void handleRemove()}
                >
                  Remove connection
                </Button>
              ) : conn.outgoing ? (
                <>
                  <Button disabled className="h-11 rounded-full">
                    Requested
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-11 rounded-full text-ink/65 hover:text-ink"
                    disabled={busy}
                    onClick={() => void handleRemove()}
                  >
                    Withdraw request
                  </Button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-ink/15 bg-transparent"
                    disabled={busy}
                    onClick={() => void handleDecline()}
                  >
                    Decline
                  </Button>
                  <Button
                    className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover"
                    loading={busy}
                    onClick={() => void handleAccept()}
                  >
                    Accept
                  </Button>
                </div>
              )}
              {canModerate && (
                <Button
                  variant="ghost"
                  className="h-11 rounded-full text-ink/65 hover:text-ink"
                  disabled={busy}
                  onClick={() => void handleHidden()}
                >
                  {member.hidden ? "Show in directory" : "Hide from directory"}
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
