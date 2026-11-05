import {
  IconCamera,
  IconLoader2,
  IconPencil,
  IconPlus,
  IconUserPlus,
  IconX,
} from "@tabler/icons-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { PhotoCropDialog } from "@/components/PhotoCropDialog";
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  initialsOf,
  inviteeName,
  memberName,
  type Team,
} from "@/shared/lib/teams";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { CodeBox } from "../../codes/components/SponsorCodeCards";
import { useCodesStore } from "../../codes/store";
import {
  cancelInvite,
  createTeam,
  inviteTeammate,
  leaveTeam,
  renameTeam,
} from "../api";
import { useTeamStore } from "../store";

const CARD =
  "rounded-xl bg-surface p-5 theme-light:border theme-light:border-ink/10";
const PRIMARY_BUTTON =
  "h-11 rounded-full bg-tide px-5 text-sm font-normal text-white hover:bg-tide-hover";
const TEAM_BRANCH_CLASS =
  "relative pl-6 before:absolute before:top-0 before:left-0 before:h-full before:border-l before:border-ink/15 last:before:h-1/2 after:absolute after:top-1/2 after:left-0 after:w-4 after:border-t after:border-ink/15";

/** Shown to a super admin previewing the team section. */
const TEAMS_PREVIEW_NOTE =
  "Teams are for hackers. As a super admin you can look, but not create a team or invite anyone.";

/** Invite a teammate by the email they use on Harp. */
function InviteForm({
  roomLeft,
  preview,
  compact = false,
}: {
  roomLeft: number;
  preview?: boolean;
  compact?: boolean;
}) {
  const busy = useTeamStore((s) => s.busy);
  const run = useTeamStore((s) => s.run);
  const [email, setEmail] = useState("");
  const [expanded, setExpanded] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (preview) {
      toast.warning(TEAMS_PREVIEW_NOTE);
      return;
    }
    const value = email.trim();
    if (!value) return;
    if (await run(() => inviteTeammate(value), `Invite sent to ${value}`)) {
      setEmail("");
      setExpanded(false);
    }
  };

  if (roomLeft <= 0) {
    return (
      <p className="text-sm font-light text-ink/65">
        Your team is full. Cancel an invite to make room.
      </p>
    );
  }
  if (compact) {
    return expanded ? (
      <form
        onSubmit={(event) => void submit(event)}
        className="flex h-14 w-full items-center justify-between gap-2 px-3 py-2"
      >
        <div className="relative flex h-10 w-64 max-w-full min-w-0 items-center gap-2">
          <IconUserPlus
            className="size-4 shrink-0 text-ink/65"
            strokeWidth={1.5}
          />
          <input
            autoFocus
            type="email"
            value={email}
            disabled={busy}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => {
              if (!email.trim()) setExpanded(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setEmail("");
                setExpanded(false);
              }
            }}
            placeholder="Teammate's Harp email"
            aria-label="Teammate's email"
            className="min-w-0 flex-1 bg-transparent text-sm font-light text-ink outline-none placeholder:text-ink/55"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left animate-[underline-grow_300ms_ease-out_forwards] bg-ink/40 motion-reduce:animate-none"
          />
        </div>
        <Button
          type="submit"
          disabled={busy || !email.trim()}
          className="h-8 shrink-0 rounded-full bg-tide px-3 text-xs font-normal text-white hover:bg-tide-hover"
        >
          Invite
        </Button>
      </form>
    ) : (
      <div className="flex h-14 w-full items-center px-3 py-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Invite hacker"
              onClick={() => setExpanded(true)}
              className="flex size-9 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-ice/50 focus-visible:outline-none"
            >
              <IconUserPlus className="size-4" strokeWidth={1.5} />
            </button>
          </TooltipTrigger>
          <TooltipContent>Invite hacker</TooltipContent>
        </Tooltip>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2">
      <Input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Teammate's Harp email"
        aria-label="Teammate's email"
        className="h-11 flex-1 rounded-full border-ink/15 bg-transparent px-4"
      />
      <Button
        type="submit"
        disabled={busy || !email.trim()}
        className={PRIMARY_BUTTON}
      >
        Invite
      </Button>
    </form>
  );
}

/** Keep the team name in place while it is being edited. */
function TeamName({
  team,
  name,
  onChange,
}: {
  team: Team;
  name: string;
  onChange: (name: string) => void;
}) {
  const busy = useTeamStore((s) => s.busy);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const run = useTeamStore((state) => state.run);
  const save = async () => {
    if (!editing || busy || saving.current) return;
    const value = name.trim();
    if (value.length < 2) {
      onChange(team.name);
      setEditing(false);
      return;
    }
    if (value === team.name) {
      setEditing(false);
      return;
    }
    saving.current = true;
    try {
      if (await run(() => renameTeam(value), "Team renamed")) {
        onChange(value);
        setEditing(false);
      }
    } finally {
      saving.current = false;
    }
  };

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div className="relative min-w-0 flex-1">
        <input
          ref={input}
          value={name}
          readOnly={!editing}
          disabled={busy}
          maxLength={32}
          aria-label="Team name"
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }

            if (event.key === "Escape" && editing) {
              event.preventDefault();
              event.stopPropagation();
              onChange(team.name);
              setEditing(false);
            }
          }}
          className="w-full min-w-0 bg-transparent text-xl leading-7 font-light tracking-tight text-ink outline-none"
        />
        {editing && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left animate-[underline-grow_300ms_ease-out_forwards] bg-ink/40 motion-reduce:animate-none"
          />
        )}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setEditing(true);
              input.current?.focus();
            }}
            aria-label="Edit team name"
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink"
          >
            <IconPencil className="size-4" strokeWidth={1.5} />
          </button>
        </TooltipTrigger>
        <TooltipContent>Edit team name</TooltipContent>
      </Tooltip>
    </div>
  );
}

/** A confirm step for leaving the team. */
function ConfirmButton({
  label,
  title,
  description,
  confirm,
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  confirm: string;
  onConfirm: () => void;
}) {
  const busy = useTeamStore((s) => s.busy);
  const [confirmation, setConfirmation] = useState("");
  const canLeave = confirmation === "leave" && !busy;
  return (
    <AlertDialog onOpenChange={() => setConfirmation("")}>
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          disabled={busy}
          className="h-8 rounded-full border-ink/15 bg-transparent px-3 text-xs font-normal text-ink/65 hover:bg-surface-2"
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-xl border-[#E5E5E5]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg font-light tracking-tight text-ink">
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription className="font-light text-ink/65">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="flex flex-col gap-2 text-sm font-light text-ink/65">
          Type “leave” to confirm.
          <Input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder="leave"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy}
            className="h-11 rounded-full border-ink/15 bg-transparent px-4 text-ink"
          />
        </label>
        <AlertDialogFooter className="gap-3">
          <AlertDialogCancel className="h-11 rounded-full border-[#D9D9D9] px-6 font-normal hover:bg-[#F5F5F5] theme-dark:border-transparent theme-dark:bg-transparent theme-dark:text-ink theme-dark:shadow-none theme-dark:hover:bg-ink/5 theme-dark:hover:text-ink">
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={!canLeave}
            onClick={(event) => {
              if (!canLeave) {
                event.preventDefault();
                return;
              }
              onConfirm();
            }}
            className="h-11 rounded-full bg-[#D14343] px-6 font-normal text-white hover:bg-[#C03939]"
          >
            {confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CreateTeamButton({
  preview,
  onCreated,
  className,
  defaultOpen = false,
}: {
  preview?: boolean;
  onCreated?: () => void;
  className?: string;
  /** Opens the dialog on mount. */
  defaultOpen?: boolean;
}) {
  const busy = useTeamStore((s) => s.busy);
  const run = useTeamStore((s) => s.run);
  const user = useUserStore((s) => s.user);
  const [open, setOpen] = useState(defaultOpen);
  const [name, setName] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || name.trim().length < 2) return;
    if (preview) {
      toast.warning(TEAMS_PREVIEW_NOTE);
      return;
    }
    if (await run(() => createTeam(name.trim()), "Team created")) {
      onCreated?.();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setName("");
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          className={cn(
            "h-8 w-28 rounded-full bg-tide px-3 text-xs font-normal text-white hover:bg-tide-hover",
            className,
          )}
        >
          Create team
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-xl border-ink/10 bg-surface p-8 text-ink sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-light tracking-tight">
            Create team
          </DialogTitle>
          <DialogDescription className="font-light text-ink/65">
            Name your team to get started. You can add teammates after creating
            it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)}>
          <div className="flex items-center gap-4">
            <Avatar className="size-16 border border-ink/15">
              <AvatarFallback className="bg-ink/10 text-lg font-light text-ink">
                {name.trim() ? (
                  initialsOf(name)
                ) : (
                  <IconPlus className="size-5" strokeWidth={1.5} />
                )}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="relative">
                <input
                  autoFocus
                  required
                  minLength={2}
                  maxLength={32}
                  value={name}
                  disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Team name"
                  aria-label="Team name"
                  className="w-full min-w-0 bg-transparent text-xl leading-7 font-light tracking-tight text-ink outline-none placeholder:text-ink/45"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left animate-[underline-grow_300ms_ease-out_forwards] bg-ink/40 motion-reduce:animate-none"
                />
              </div>
              <p className="mt-1 text-xs font-light text-ink/55">
                You're the first teammate
              </p>
            </div>
          </div>
          <ul className="mt-2 ml-8">
            <li className={TEAM_BRANCH_CLASS}>
              <div className="flex min-h-14 items-center gap-3 px-3 py-2">
                <Avatar className="size-9">
                  <AvatarFallback className="bg-ink/10 text-xs text-ink">
                    {initialsOf(user?.email ?? "You")}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">You</p>
                  <p className="truncate text-xs font-light text-ink/55">
                    {user?.email}
                  </p>
                </div>
              </div>
            </li>
          </ul>
          <div className="mt-2 flex justify-end">
            <Button
              type="submit"
              disabled={busy || name.trim().length < 2}
              className="h-8 rounded-full bg-tide px-3 text-xs font-normal text-white hover:bg-tide-hover"
            >
              Create team
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The hacker's team on their profile: its photo, name, members, the invites
 * it sent, and the codes it holds. Members manage team details and leave voluntarily.
 */
export function TeamSection({
  preview,
  hideEmpty = false,
}: {
  preview?: boolean;
  hideEmpty?: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const data = useTeamStore((s) => s.data);
  const loaded = useTeamStore((s) => s.loaded);
  const busy = useTeamStore((s) => s.busy);
  const { load, run, uploadPhoto } = useTeamStore.getState();
  const pools = useCodesStore((s) => s.pools);
  const loadCodes = useCodesStore((s) => s.load);
  const me = useUserStore((s) => s.user?.id);
  const [framing, setFraming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    void loadCodes(controller.signal);
    return () => controller.abort();
  }, [load, loadCodes]);

  useEffect(() => {
    if (!loaded || !data || searchParams.get("editTeam") !== "1") return;
    if (data.team) {
      setDraftName(data.team.name);
      setEditing(true);
    }
    document.getElementById("team")?.scrollIntoView({ block: "nearest" });
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("editTeam");
        return next;
      },
      { replace: true },
    );
  }, [loaded, data, searchParams, setSearchParams]);

  if (!loaded || !data) return null;
  const team = data.team;
  const teamCodes = pools.filter((p) => p.per_team && p.code);

  const renderTeamCard = (editable: boolean) => {
    if (!team) return null;
    return (
      <div className={editable ? "" : `relative ${CARD}`}>
        <div
          className={
            editable
              ? "flex items-center gap-4"
              : "flex items-center gap-4 pr-11"
          }
        >
          <button
            type="button"
            onClick={() => setFraming(true)}
            disabled={!editable || busy}
            aria-label={team.photo_url ? "Change team photo" : "Add team photo"}
            className="group relative shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ice/50 focus-visible:outline-none"
          >
            <Avatar className="size-16 border border-ink/15">
              {team.photo_url && (
                <AvatarImage
                  src={team.photo_url}
                  alt=""
                  className="object-cover"
                />
              )}
              <AvatarFallback className="bg-ink/10 text-lg font-light text-ink">
                {initialsOf(team.name)}
              </AvatarFallback>
            </Avatar>
            {editable && (
              <span className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border border-ink/15 bg-surface text-ink/85">
                {busy ? (
                  <IconLoader2 className="size-3.5 animate-spin" />
                ) : (
                  <IconCamera className="size-3.5" strokeWidth={1.75} />
                )}
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            {editable ? (
              <TeamName
                key={team.id}
                team={team}
                name={draftName}
                onChange={setDraftName}
              />
            ) : (
              <p className="truncate text-xl font-light tracking-tight text-ink">
                {team.name}
              </p>
            )}
            <p className="text-xs font-light text-ink/55">
              {team.members.length} of {data.max_team_size}
              {team.invites.length > 0 &&
                ` · ${team.invites.length} invite${team.invites.length === 1 ? "" : "s"} out`}
            </p>
          </div>
          {!editable && (
            <DialogTrigger asChild>
              <button
                type="button"
                aria-label="Edit team"
                className="absolute top-2 right-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-ice/50 focus-visible:outline-none"
              >
                <IconPencil className="size-4" strokeWidth={1.5} />
              </button>
            </DialogTrigger>
          )}
        </div>
        {editable && framing && (
          <PhotoCropDialog
            title="Team photo"
            onClose={() => setFraming(false)}
            currentUrl={team.photo_url}
            fallback={initialsOf(team.name)}
            busy={busy}
            onSave={uploadPhoto}
          />
        )}

        <ul className="mt-2 ml-8">
          {team.members.map((m) => (
            <li key={m.user_id} className={TEAM_BRANCH_CLASS}>
              <div className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2">
                <Avatar className="size-9">
                  {m.photo_url && (
                    <AvatarImage
                      src={m.photo_url}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="object-cover"
                    />
                  )}
                  <AvatarFallback className="bg-ink/10 text-xs text-ink">
                    {initialsOf(memberName(m))}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">
                    {memberName(m)}
                    {m.user_id === me && (
                      <span className="text-ink/55"> (you)</span>
                    )}
                  </p>
                  <p className="truncate text-xs font-light text-ink/55">
                    {m.email}
                  </p>
                </div>
              </div>
            </li>
          ))}
          {team.invites.map((invite) => (
            <li key={invite.id} className={TEAM_BRANCH_CLASS}>
              <div className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2">
                <Avatar className="size-9">
                  <AvatarFallback className="bg-transparent text-xs text-ink/55 outline outline-dashed outline-ink/25">
                    {initialsOf(inviteeName(invite))}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink/75">
                    {inviteeName(invite)}
                  </p>
                  <p className="truncate text-xs font-light text-ink/55">
                    Invited, waiting on them
                  </p>
                </div>
                {editable && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => cancelInvite(invite.id),
                        "Invite cancelled",
                      )
                    }
                    aria-label={`Cancel the invite to ${inviteeName(invite)}`}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink"
                  >
                    <IconX className="size-4" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </li>
          ))}
          {editable && (
            <li className={TEAM_BRANCH_CLASS}>
              <InviteForm
                compact
                roomLeft={
                  data.max_team_size - team.members.length - team.invites.length
                }
              />
            </li>
          )}
        </ul>

        {!editable &&
          teamCodes.map((pool) => (
            <div key={pool.sponsor_id} className="mt-4">
              <p className="text-sm text-ink">{pool.sponsor_name}</p>
              <CodeBox pool={pool} />
            </div>
          ))}

        {editable && (
          <div className="mt-2 -mx-3 -mb-3 flex items-center justify-between gap-3">
            <ConfirmButton
              label="Leave team"
              title={`Leave ${team.name}?`}
              description={
                team.members.length === 1
                  ? "You're the only one on it, so the team will be deleted."
                  : "You can join or start another team after."
              }
              confirm="Leave"
              onConfirm={() => {
                void run(leaveTeam, "You left the team").then((left) => {
                  if (left) {
                    setEditing(false);
                    setFraming(false);
                  }
                });
              }}
            />
          </div>
        )}
      </div>
    );
  };

  if (!team && hideEmpty) return null;

  return (
    <section id="team" className="scroll-mt-6">
      <h2 className="mb-2 text-sm font-light text-ink/65">Team</h2>
      {!team ? (
        <CreateTeamButton
          preview={preview}
          onCreated={() => {
            const created = useTeamStore.getState().data?.team;
            if (created) {
              setDraftName(created.name);
              setEditing(true);
            }
          }}
        />
      ) : (
        <Dialog
          open={editing}
          onOpenChange={(open) => {
            if (open) setDraftName(team.name);
            setEditing(open);
            if (!open) setFraming(false);
          }}
        >
          {renderTeamCard(false)}
          <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-xl border-[#E5E5E5] bg-surface p-8 text-ink sm:max-w-xl">
            <DialogHeader>
              <DialogTitle className="text-lg font-light tracking-tight">
                Edit team
              </DialogTitle>
              <DialogDescription className="font-light text-ink/65">
                Update your team photo and name, manage invites, or leave the
                team.
              </DialogDescription>
            </DialogHeader>
            {renderTeamCard(true)}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
