import {
  IconCamera,
  IconLoader2,
  IconPencil,
  IconX,
} from "@tabler/icons-react";
import { type FormEvent, useEffect, useState } from "react";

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
import { Input } from "@/components/ui/input";
import {
  initialsOf,
  inviteeName,
  memberName,
  type Team,
} from "@/shared/lib/teams";
import { useUserStore } from "@/shared/stores";

import { CodeBox } from "../../codes/components/SponsorCodeCards";
import { useCodesStore } from "../../codes/store";
import {
  cancelInvite,
  createTeam,
  inviteTeammate,
  leaveTeam,
  removeTeammate,
  renameTeam,
} from "../api";
import { useTeamStore } from "../store";

const CARD =
  "rounded-xl bg-surface p-5 theme-light:border theme-light:border-ink/10";
const OUTLINE_BUTTON =
  "h-11 rounded-full border-ink/15 bg-transparent px-5 text-sm font-normal text-ink hover:bg-surface-2";
const PRIMARY_BUTTON =
  "h-11 rounded-full bg-tide px-5 text-sm font-normal text-white hover:bg-tide-hover";

/** Invite a teammate by the email they use on Harp. */
function InviteForm({ roomLeft }: { roomLeft: number }) {
  const busy = useTeamStore((s) => s.busy);
  const run = useTeamStore((s) => s.run);
  const [email, setEmail] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    if (await run(() => inviteTeammate(value), `Invite sent to ${value}`)) {
      setEmail("");
    }
  };

  if (roomLeft <= 0) {
    return (
      <p className="text-sm font-light text-ink/65">
        Your team is full. Cancel an invite to make room.
      </p>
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

/** The team's name, editable in place by anyone on it. */
function TeamName({ team }: { team: Team }) {
  const busy = useTeamStore((s) => s.busy);
  const run = useTeamStore((s) => s.run);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(team.name);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() === team.name) {
      setEditing(false);
      return;
    }
    if (await run(() => renameTeam(name), "Team renamed")) setEditing(false);
  };

  if (editing) {
    return (
      <form onSubmit={(e) => void save(e)} className="flex min-w-0 gap-2">
        <Input
          autoFocus
          value={name}
          maxLength={32}
          onChange={(e) => setName(e.target.value)}
          aria-label="Team name"
          className="h-10 min-w-0 flex-1 border-ink/15 bg-transparent"
        />
        <Button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
          Save
        </Button>
      </form>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      <h3 className="truncate text-xl font-light tracking-tight text-ink">
        {team.name}
      </h3>
      <button
        type="button"
        onClick={() => {
          setName(team.name);
          setEditing(true);
        }}
        aria-label="Rename team"
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink"
      >
        <IconPencil className="size-4" strokeWidth={1.5} />
      </button>
    </div>
  );
}

/** A confirm step for removing someone or leaving. */
function ConfirmButton({
  label,
  title,
  description,
  confirm,
  onConfirm,
  icon,
}: {
  label: string;
  title: string;
  description: string;
  confirm: string;
  onConfirm: () => void;
  icon?: boolean;
}) {
  const busy = useTeamStore((s) => s.busy);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {icon ? (
          <button
            type="button"
            disabled={busy}
            aria-label={label}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink"
          >
            <IconX className="size-4" strokeWidth={1.5} />
          </button>
        ) : (
          <Button variant="outline" disabled={busy} className={OUTLINE_BUTTON}>
            {label}
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function NoTeam() {
  const busy = useTeamStore((s) => s.busy);
  const run = useTeamStore((s) => s.run);
  const [name, setName] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => createTeam(name), "Team created")) setName("");
  };

  return (
    <div className={CARD}>
      <p className="text-sm font-light text-ink/75">
        Hardware, 3D prints and sponsor codes are shared with your team, so you
        only ask once. Name your team, or invite someone and we&apos;ll start
        one for you.
      </p>
      <form onSubmit={(e) => void submit(e)} className="mt-4 flex gap-2">
        <Input
          value={name}
          maxLength={32}
          onChange={(e) => setName(e.target.value)}
          placeholder="Team name"
          aria-label="Team name"
          className="h-11 flex-1 rounded-full border-ink/15 bg-transparent px-4"
        />
        <Button
          type="submit"
          disabled={busy || name.trim().length < 2}
          className={PRIMARY_BUTTON}
        >
          Create
        </Button>
      </form>
      <div className="mt-4">
        <InviteForm roomLeft={1} />
      </div>
    </div>
  );
}

/**
 * The hacker's team on their profile: its photo, name, members, the invites
 * it sent, and the codes it holds. Everyone on the team can change all of it.
 */
export function TeamSection() {
  const data = useTeamStore((s) => s.data);
  const loaded = useTeamStore((s) => s.loaded);
  const busy = useTeamStore((s) => s.busy);
  const { load, run, uploadPhoto } = useTeamStore.getState();
  const pools = useCodesStore((s) => s.pools);
  const loadCodes = useCodesStore((s) => s.load);
  const me = useUserStore((s) => s.user?.id);
  const [framing, setFraming] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    void loadCodes(controller.signal);
    return () => controller.abort();
  }, [load, loadCodes]);

  if (!loaded || !data) return null;
  const team = data.team;
  const teamCodes = pools.filter((p) => p.per_team && p.code);

  return (
    <section>
      <h2 className="mb-2 text-sm font-light text-ink/65">Team</h2>
      {!team ? (
        <NoTeam />
      ) : (
        <div className={CARD}>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setFraming(true)}
              disabled={busy}
              aria-label={
                team.photo_url ? "Change team photo" : "Add team photo"
              }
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
              <span className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border border-ink/15 bg-surface text-ink/85">
                {busy ? (
                  <IconLoader2 className="size-3.5 animate-spin" />
                ) : (
                  <IconCamera className="size-3.5" strokeWidth={1.75} />
                )}
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <TeamName key={team.name} team={team} />
              <p className="text-xs font-light text-ink/55">
                {team.members.length} of {data.max_team_size} ·{" "}
                {team.invites.length > 0
                  ? `${team.invites.length} invite${team.invites.length === 1 ? "" : "s"} out`
                  : "everyone here is equal"}
              </p>
            </div>
          </div>
          {framing && (
            <PhotoCropDialog
              title="Team photo"
              onClose={() => setFraming(false)}
              currentUrl={team.photo_url}
              fallback={initialsOf(team.name)}
              busy={busy}
              onSave={uploadPhoto}
            />
          )}

          <ul className="mt-4 divide-y divide-ink/10">
            {team.members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 py-2">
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
                {m.user_id !== me && (
                  <ConfirmButton
                    icon
                    label={`Remove ${memberName(m)}`}
                    title={`Remove ${memberName(m)}?`}
                    description="They'll be taken off the team and told. Requests the team already sent stay as they are."
                    confirm="Remove"
                    onConfirm={() =>
                      void run(() => removeTeammate(m.user_id), "Removed")
                    }
                  />
                )}
              </li>
            ))}
            {team.invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-3 py-2">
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
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(() => cancelInvite(invite.id), "Invite cancelled")
                  }
                  aria-label={`Cancel the invite to ${inviteeName(invite)}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink"
                >
                  <IconX className="size-4" strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-4">
            <InviteForm
              roomLeft={
                data.max_team_size - team.members.length - team.invites.length
              }
            />
          </div>

          {teamCodes.map((pool) => (
            <div key={pool.sponsor_id} className="mt-4">
              <p className="text-sm text-ink">{pool.sponsor_name}</p>
              <CodeBox pool={pool} />
            </div>
          ))}

          <div className="mt-5 flex justify-end">
            <ConfirmButton
              label="Leave team"
              title={`Leave ${team.name}?`}
              description={
                team.members.length === 1
                  ? "You're the only one on it, so the team will be deleted."
                  : "You can join or start another team after."
              }
              confirm="Leave"
              onConfirm={() => void run(leaveTeam, "You left the team")}
            />
          </div>
        </div>
      )}
    </section>
  );
}
