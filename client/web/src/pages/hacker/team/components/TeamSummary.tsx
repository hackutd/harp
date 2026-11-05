import { useEffect } from "react";
import { Link } from "react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { initialsOf, isSolo, memberName } from "@/shared/lib/teams";

import { useTeamStore } from "../store";
import { CreateTeamButton } from "./TeamSection";

/**
 * Who a request goes out for: the hacker's team as it stands, or just them,
 * with a link to the profile where teams are made. Replaces typing teammates'
 * emails on every request.
 */
export function TeamSummary() {
  const data = useTeamStore((s) => s.data);
  const loaded = useTeamStore((s) => s.loaded);
  const load = useTeamStore((s) => s.load);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const team = data?.team;

  return (
    <section>
      <h3 className="text-sm font-medium text-ink/65">Team</h3>
      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {!loaded ? (
            <p className="text-sm font-light text-ink/65">Loading team…</p>
          ) : team ? (
            <div className="flex items-center gap-3">
              <Avatar className="size-10 border border-ink/15">
                {team.photo_url && (
                  <AvatarImage
                    src={team.photo_url}
                    alt=""
                    className="object-cover"
                  />
                )}
                <AvatarFallback className="bg-ink/10 text-xs text-ink">
                  {initialsOf(team.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink">{team.name}</p>
                <p className="truncate text-xs font-light text-ink/65">
                  {team.members
                    .map((m) => m.first_name || memberName(m))
                    .join(", ")}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm font-light text-ink/65">
              Just you for now. Sending this makes you a team of one.
            </p>
          )}
        </div>
        {/* Created in place so a half-filled request isn't lost. */}
        {loaded && !team ? (
          <CreateTeamButton className="shrink-0" />
        ) : (
          <Button
            asChild
            className="h-8 shrink-0 rounded-full bg-tide px-3 text-xs font-normal text-white hover:bg-tide-hover"
          >
            <Link to="/app/profile?editTeam=1#team">
              {isSolo(team ?? null) ? "Invite teammates" : "Manage your team"}
            </Link>
          </Button>
        )}
      </div>
    </section>
  );
}
