import {
  IconBrandDiscord,
  IconCheck,
  IconCopy,
  IconLock,
  IconMessageCircle,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { fireAcceptedConfetti, PARTY_COLORS } from "@/components/confetti";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/shared/hooks";
import { errorAlert } from "@/shared/lib/api";
import { cn } from "@/shared/lib/utils";

import {
  acceptConnection,
  connectWith,
  declineConnection,
  removeConnection,
  setMemberHidden,
} from "../api";
import { contactType, FIELD_CLASS, ICEBREAKER_QUESTIONS } from "../constants";
import { useDirectoryStore } from "../store";
import type { DirectoryContact, DirectoryMember } from "../types";
import { useSwipeDownToClose } from "../useSwipeDownToClose";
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

const CHIP = "rounded-full bg-ink/5 px-3 py-1 text-xs text-ink/85";
const SECTION_LABEL = "text-xs font-light text-ink/55";
// The phone view's exit: the polaroid and blur fade while the details slide down.
const PHONE_EXIT_MS = 300;
const PHONE_EXIT_FADE =
  "animate-out duration-300 fade-out-0 [animation-fill-mode:forwards]";

// Phone numbers aren't links: they're copied instead.
function contactHref(c: DirectoryContact): string | undefined {
  if (c.type === "instagram")
    return `https://instagram.com/${c.value.replace(/^@/, "")}`;
  if (/^https?:\/\//i.test(c.value)) return c.value;
  if (c.type === "linkedin") return `https://${c.value.replace(/^\/+/, "")}`;
  return undefined;
}

interface Reach {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: string;
  href?: string;
}

async function copyReach(label: string, value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
    return true;
  } catch {
    toast.error("Couldn't copy. Select the text instead.");
    return false;
  }
}

function ReachRow({ icon: Icon, label, value, href }: Reach) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!(await copyReach(label, value))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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

/** A contact as a small pill, so a phone fits several on a line: links open, the rest copy. */
function ReachPill({ icon: Icon, label, value, href }: Reach) {
  const cls =
    "inline-flex h-9 max-w-full min-w-0 items-center gap-1.5 rounded-full border border-ink/15 bg-surface px-3 text-xs text-ink transition-colors hover:bg-surface-2";
  const body = (
    <>
      <Icon className="size-4 shrink-0" strokeWidth={1.5} />
      <span className="min-w-0 truncate">{value}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {body}
    </a>
  ) : (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      onClick={() => void copyReach(label, value)}
      className={cls}
    >
      {body}
    </button>
  );
}

type MemberActionsProps = Omit<MemberDialogProps, "onOpenChange"> & {
  member: DirectoryMember;
  /** Show an incoming request's note; phones show it on the polaroid instead. */
  showNote?: boolean;
  /** Called after an action that changes the connection succeeds. */
  onDone?: () => void;
  /** Called as a pending request you sent is withdrawn, before it's dropped. */
  onWithdrawn?: () => void;
};

/** The request note and the connect, accept or remove buttons for a member. */
export function MemberActions({
  member,
  isSelf,
  canModerate,
  connectBlock,
  onDone,
  onWithdrawn,
  showNote = true,
}: MemberActionsProps) {
  const base = useDirectoryBase();
  const replaceMember = useDirectoryStore((s) => s.replaceMember);
  const dropConnection = useDirectoryStore((s) => s.dropConnection);
  const fetchStatus = useDirectoryStore((s) => s.fetchStatus);
  const fetchMembers = useDirectoryStore((s) => s.fetchMembers);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const name = memberName(member);
  const conn = member.connection;

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    try {
      if (await action()) {
        void fetchStatus();
        onDone?.();
      }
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
      if (conn.outgoing && conn.status === "pending") onWithdrawn?.();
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
    <>
      {showNote &&
        conn?.note &&
        !conn.outgoing &&
        conn.status === "pending" && (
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
                className="bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_100%] bg-[length:0_1px] bg-no-repeat text-ice transition-[background-size] duration-300 ease-out hover:bg-[length:100%_1px] motion-reduce:transition-none"
              >
                {connectBlock === "hidden"
                  ? "Show your card in the directory"
                  : "Add a photo and display name"}
              </Link>{" "}
              to start connecting.
            </p>
          )
        ) : conn.status === "accepted" ? (
          // Confirmed first: Remove takes Accept's spot, so a double tap would undo it.
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                className="h-11 rounded-full text-red-400 hover:bg-red-400/10 hover:text-red-400"
                loading={busy}
              >
                Remove connection
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="rounded-xl border-ink/10">
              <AlertDialogHeader>
                <AlertDialogTitle className="font-light tracking-tight text-ink">
                  Remove {name}?
                </AlertDialogTitle>
                <AlertDialogDescription className="font-light text-ink/65">
                  You&apos;ll both lose each other&apos;s contact info, and
                  you&apos;d have to send a new request to connect again.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-3">
                <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5">
                  Keep connection
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void handleRemove()}
                  className="h-11 rounded-full bg-destructive px-6 font-normal text-white hover:bg-destructive-hover"
                >
                  Remove
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : conn.outgoing ? (
          <>
            <Button disabled className="h-11 rounded-full">
              Requested
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-11 rounded-full text-ink/65 hover:text-ink"
                  disabled={busy}
                >
                  Withdraw request
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="rounded-xl border-ink/10">
                <AlertDialogHeader>
                  <AlertDialogTitle className="font-light tracking-tight text-ink">
                    Withdraw your request?
                  </AlertDialogTitle>
                  <AlertDialogDescription className="font-light text-ink/65">
                    {name} won&apos;t be able to accept it. You can send a new
                    one later.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-3">
                  <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5">
                    Keep request
                  </AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void handleRemove()}
                    className="h-11 rounded-full bg-destructive px-6 font-normal text-white hover:bg-destructive-hover"
                  >
                    Withdraw
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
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
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                className="h-11 rounded-full text-ink/65 hover:text-ink"
                disabled={busy}
              >
                {member.hidden ? "Show in directory" : "Hide from directory"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="rounded-xl border-ink/10">
              <AlertDialogHeader>
                <AlertDialogTitle className="font-light tracking-tight text-ink">
                  {member.hidden
                    ? `Show ${name} in the directory?`
                    : `Hide ${name} from the directory?`}
                </AlertDialogTitle>
                <AlertDialogDescription className="font-light text-ink/65">
                  {member.hidden
                    ? "Everyone will see their card again, unless they've hidden it themselves."
                    : "Only organizers will see their card. You can show it again from here."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-3">
                <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5">
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void handleHidden()}
                  className={cn(
                    "h-11 rounded-full px-6 font-normal text-white",
                    member.hidden
                      ? "bg-tide hover:bg-tide-hover"
                      : "bg-destructive hover:bg-destructive-hover",
                  )}
                >
                  {member.hidden ? "Show" : "Hide"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </>
  );
}

/**
 * Everything about a member below their polaroid: icebreaker, skills, team,
 * interests, contacts. Compact (phones) clamps the icebreaker, puts skills and
 * interests on one line of chips and contacts in pills, so it all fits on screen.
 */
export function MemberDetails({
  member,
  isSelf,
  compact = false,
}: {
  member: DirectoryMember;
  isSelf: boolean;
  compact?: boolean;
}) {
  const name = memberName(member);
  const question = member.icebreaker_question
    ? (ICEBREAKER_QUESTIONS[member.icebreaker_question] ?? null)
    : null;
  const revealed = isSelf || member.connection?.status === "accepted";
  const reach: Reach[] = [
    ...(member.discord
      ? [{ icon: IconBrandDiscord, label: "Discord", value: member.discord }]
      : []),
    ...member.contacts.map((c) => {
      const type = contactType(c.type);
      return {
        icon: type.icon,
        label: c.type === "other" ? c.label || type.label : type.label,
        value: c.value,
        href: contactHref(c),
      };
    }),
  ];

  return (
    <>
      {question && member.icebreaker_answer && (
        <section>
          <p className={SECTION_LABEL}>{question}</p>
          <p
            className={cn(
              "mt-1 text-sm font-light text-ink",
              compact && "line-clamp-3",
            )}
          >
            {member.icebreaker_answer}
          </p>
        </section>
      )}

      {compact ? (
        (member.skills.length > 0 || member.interests.length > 0) && (
          <section>
            {/* Each word wears its chips' colour, so the key is the label itself. */}
            <p className={SECTION_LABEL}>
              <span className="rounded-full bg-tide/25 px-1.5 py-0.5 text-ink/85">
                Skills
              </span>{" "}
              and{" "}
              <span className="rounded-full bg-ink/5 px-1.5 py-0.5 text-ink/85">
                interests
              </span>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {member.skills.map((s) => (
                <span key={s} className={cn(CHIP, "bg-tide/25")}>
                  {s}
                </span>
              ))}
              {member.interests.map((s) => (
                <span key={s} className={CHIP}>
                  {s}
                </span>
              ))}
            </div>
          </section>
        )
      ) : (
        <>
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
        </>
      )}

      <section>
        <p className={SECTION_LABEL}>How to reach {isSelf ? "you" : name}</p>
        {revealed && compact && reach.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {reach.map((c, i) => (
              <ReachPill key={i} {...c} />
            ))}
          </div>
        ) : revealed ? (
          <div className="mt-2 divide-y divide-ink/10 overflow-hidden rounded-lg border border-ink/10 bg-surface">
            {reach.map((c, i) => (
              <ReachRow key={i} {...c} />
            ))}
            {reach.length === 0 && (
              <p className="px-4 py-3 text-sm font-light text-ink/65">
                Nothing here yet.
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-sm font-light text-ink/65">
            <IconLock className="size-4 shrink-0" strokeWidth={1.5} />
            Connect to see their contacts.
          </p>
        )}
      </section>
    </>
  );
}

export function MemberDialog({
  member: liveMember,
  onOpenChange,
  isSelf,
  canModerate,
  connectBlock,
}: MemberDialogProps) {
  const isMobile = useIsMobile();
  // Closing plays the exit animation first; the page is told once it ends.
  const [open, setOpen] = useState(true);
  // Phones run their own exit (the polaroid fades, the details slide down),
  // since the dialog's would fade both together.
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => onOpenChange(false), PHONE_EXIT_MS);
    return () => clearTimeout(t);
  }, [closing, onOpenChange]);
  // Phones: pulling the details down closes the card.
  const swipe = useSwipeDownToClose(() => setClosing(true));
  // Withdrawing a request closes the card, and it keeps showing as it was
  // while it animates away rather than flipping to the connect form.
  const [frozen, setFrozen] = useState<DirectoryMember | null>(null);
  const member = frozen ?? liveMember;
  const conn = member?.connection;
  // A request waiting on you opens with its note showing, so you read it first.
  const [noteOpen, setNoteOpen] = useState(
    !!conn?.note && !conn.outgoing && conn.status === "pending",
  );
  if (!member) return null;
  const name = memberName(member);
  const handleWithdrawn = () => {
    setFrozen(member);
    if (isMobile) setClosing(true);
    else setOpen(false);
  };

  // Phones: the polaroid floats on the blurred page, and the details slide up
  // from below like the connect sheet. The photo takes whatever height they
  // leave, but at least half the screen: on short screens (small Androids) the
  // details scroll above the pinned buttons instead of squashing the photo.
  // Tapping the empty space around them closes it.
  if (isMobile) {
    const closeOnBackdrop = (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) setClosing(true);
    };
    return (
      <Dialog open onOpenChange={(next) => !next && setClosing(true)}>
        {/* "!" beats the dark theme's solid dialog and overlay colours in index.css. */}
        <DialogContent
          // Phones: leave the note box unfocused so the keyboard stays down.
          onOpenAutoFocus={(e) => e.preventDefault()}
          showCloseButton={false}
          overlayClassName={cn(
            "bg-transparent! backdrop-blur-xs",
            closing && PHONE_EXIT_FADE,
          )}
          onClick={closeOnBackdrop}
          // inset-0, not h-svh: svh is shorter than the screen once Safari's toolbar
          // collapses, which left the sheet floating above the bottom edge. No zoom,
          // or the sheet starts its slide-up from above the bottom.
          className="inset-0 flex max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-transparent! p-0 shadow-none! data-[state=open]:zoom-in-100! data-[state=closed]:zoom-out-100! sm:max-w-none"
        >
          <DialogTitle className="sr-only">{name}</DialogTitle>
          <DialogDescription className="sr-only">
            {name}&apos;s directory card
          </DialogDescription>
          <div
            onClick={closeOnBackdrop}
            className={cn(
              "min-h-0 flex-1 px-8 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-4 [container-type:size]",
              closing && PHONE_EXIT_FADE,
            )}
          >
            <Polaroid member={member} size="full" fill />
          </div>
          <div
            {...swipe}
            className={cn(
              "relative flex max-h-[50%] shrink-0 flex-col gap-3 rounded-t-xl border-t bg-background p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] theme-dark:border-white/10 theme-dark:bg-surface",
              closing
                ? "animate-out duration-300 ease-in slide-out-to-bottom [animation-fill-mode:forwards]"
                : "animate-in duration-500 ease-in-out slide-in-from-bottom",
            )}
          >
            {/* The request's note pops up above and to the left, like a tooltip. */}
            {conn?.note && (
              <div className="absolute top-3 right-3">
                <button
                  type="button"
                  aria-label={noteOpen ? "Hide message" : "Show message"}
                  aria-expanded={noteOpen}
                  onClick={() => setNoteOpen((o) => !o)}
                  className={cn(
                    "flex size-8 items-center justify-center transition-colors hover:text-ink",
                    noteOpen ? "text-ink" : "text-ink/65",
                  )}
                >
                  <IconMessageCircle className="size-4" strokeWidth={1.75} />
                </button>
                {noteOpen && (
                  <div className="absolute right-1.5 bottom-full mb-2.5 w-64 max-w-[calc(100vw-3rem)] origin-bottom-right animate-in rounded-lg bg-surface-2 px-3 py-2 text-ink shadow-lg duration-200 fade-in zoom-in-95">
                    {/* A chat tail, in from the corner, pointing at the icon. */}
                    <span
                      aria-hidden
                      className="absolute top-full right-2.5 h-[9px] w-[22px] bg-surface-2 [clip-path:path('M0_0H22Q17_0_17_5V9Q12_2.5_0_0Z')]"
                    />
                    <p className="text-xs text-ink/55">
                      {conn.outgoing ? "Your message" : `${name}'s message`}
                    </p>
                    <p className="mt-0.5 text-sm font-light">
                      &ldquo;{conn.note}&rdquo;
                    </p>
                  </div>
                )}
              </div>
            )}
            {canModerate && member.hidden && (
              <p className="text-center text-xs text-ink/65">
                Hidden from the directory by an organizer.
              </p>
            )}
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-none">
              <MemberDetails member={member} isSelf={isSelf} compact />
            </div>
            <MemberActions
              member={member}
              isSelf={isSelf}
              canModerate={canModerate}
              connectBlock={connectBlock}
              showNote={false}
              onWithdrawn={handleWithdrawn}
            />
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        onCloseAutoFocus={() => onOpenChange(false)}
        className="max-h-[90svh] max-w-4xl overflow-y-auto rounded-xl p-5 sm:max-w-4xl sm:p-8"
      >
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
            <MemberDetails member={member} isSelf={isSelf} />
            <MemberActions
              member={member}
              isSelf={isSelf}
              canModerate={canModerate}
              connectBlock={connectBlock}
              onWithdrawn={handleWithdrawn}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
