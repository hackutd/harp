import { useEffect } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { initialsOf, inviterName } from "@/shared/lib/teams";
import { cn } from "@/shared/lib/utils";

import { useCodesStore } from "../../codes/store";
import { pillClass } from "../../components/tones";
import { acceptInvite, declineInvite } from "../api";
import { useTeamStore } from "../store";

interface TeamInviteCardsProps {
  /** Sky cards on the dashboard; plain cards elsewhere. */
  sky?: boolean;
  className?: string;
}

/**
 * One card per team invite waiting on the hacker, with Accept and Decline.
 * Renders nothing when there are none.
 */
export function TeamInviteCards({ sky, className }: TeamInviteCardsProps) {
  const data = useTeamStore((s) => s.data);
  const busy = useTeamStore((s) => s.busy);
  const { load, run } = useTeamStore.getState();

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const invites = data?.invites ?? [];
  if (invites.length === 0) return null;
  const current = data?.team;

  return (
    <>
      {invites.map((invite) => (
        <div
          key={invite.id}
          className={cn(
            "rounded-xl bg-surface p-5 text-ink",
            sky
              ? "hacker-application-card"
              : "theme-light:border theme-light:border-ink/10",
            className,
          )}
        >
          <span className={pillClass("info")}>Team invite</span>
          <div className="mt-3 flex items-center gap-3">
            <Avatar className="size-11 border border-ink/15">
              {invite.team_photo_url && (
                <AvatarImage
                  src={invite.team_photo_url}
                  alt=""
                  className="object-cover"
                />
              )}
              <AvatarFallback className="bg-ink/10 text-sm text-ink">
                {initialsOf(invite.team_name)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-light tracking-tight">
                Join {invite.team_name}
              </h2>
              <p className="text-sm font-light text-ink/65">
                {inviterName(invite)} invited you · {invite.team_size}{" "}
                {invite.team_size === 1 ? "person" : "people"} so far
              </p>
            </div>
          </div>
          <p className="mt-3 text-sm font-light text-ink/75">
            Your team shares hardware requests, 3D prints and sponsor codes.
            {current &&
              ` Joining moves you off ${current.name}${current.members.length === 1 ? ", which is then deleted" : ""}.`}
          </p>
          <div className="mt-4 flex gap-2">
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () => acceptInvite(invite.id),
                  `You joined ${invite.team_name}`,
                ).then((joined) => {
                  // The new team may already hold a sponsor code.
                  if (joined) void useCodesStore.getState().load();
                })
              }
              className="h-11 flex-1 rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
            >
              Join team
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => declineInvite(invite.id))}
              className="h-11 flex-1 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
            >
              Decline
            </Button>
          </div>
        </div>
      ))}
    </>
  );
}
