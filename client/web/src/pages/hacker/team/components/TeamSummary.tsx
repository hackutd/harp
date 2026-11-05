import { useEffect } from "react";
import { Link } from "react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsOf, memberName } from "@/shared/lib/teams";

import { useTeamStore } from "../store";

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
      {!loaded ? (
        <p className="mt-2 text-sm font-light text-ink/65">Loading team…</p>
      ) : team ? (
        <div className="mt-2 flex items-center gap-3">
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
          <div className="min-w-0">
            <p className="truncate text-sm text-ink">{team.name}</p>
            <p className="truncate text-xs font-light text-ink/65">
              {team.members
                .map((m) => m.first_name || memberName(m))
                .join(", ")}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-sm font-light text-ink/65">
          Just you for now. Sending this makes you a team of one.
        </p>
      )}
      <p className="mt-2 text-xs font-light text-ink/55">
        Everyone on the team sees it and hears about it.{" "}
        <Link
          to="/app/profile"
          className="text-ink underline underline-offset-2"
        >
          {team ? "Manage your team" : "Invite teammates"}
        </Link>
      </p>
    </section>
  );
}
