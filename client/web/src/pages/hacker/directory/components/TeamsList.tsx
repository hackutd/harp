import { useEffect, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { initialsOf, TEAM_BRANCH_CLASS } from "@/shared/lib/teams";
import { cn } from "@/shared/lib/utils";

import { fetchDirectoryTeams } from "../api";
import type { DirectoryMember, DirectoryTeam } from "../types";
import { memberInitials, memberName } from "../utils";

const GRID = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";

interface TeamsListProps {
  query: string;
  /** Your own card: lists leave you out, so it's added to your team here. */
  me: DirectoryMember | null;
  onOpen: (userId: string) => void;
}

interface Loaded {
  query: string;
  teams: DirectoryTeam[];
  total: number;
  failed: boolean;
}

/** The directory's Teams tab: every team, read only, open ones first. */
export function TeamsList({ query, me, onOpen }: TeamsListProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchDirectoryTeams(query, 0, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setLoaded({
        query,
        teams: res.data?.teams ?? [],
        total: res.data?.total ?? 0,
        failed: res.status !== 200,
      });
    });
    return () => controller.abort();
  }, [query]);

  const showMore = async () => {
    if (!loaded) return;
    setLoadingMore(true);
    const res = await fetchDirectoryTeams(query, loaded.teams.length);
    setLoadingMore(false);
    const page = res.data;
    if (!page) return;
    setLoaded((prev) => {
      if (!prev || prev.query !== query) return prev;
      // Offset paging can repeat a team when the list shifted in between.
      const seen = new Set(prev.teams.map((t) => t.id));
      return {
        ...prev,
        teams: [...prev.teams, ...page.teams.filter((t) => !seen.has(t.id))],
        total: page.total,
      };
    });
  };

  const current = loaded?.query === query ? loaded : null;

  return (
    <div className="mt-3 min-h-0 flex-1 overflow-y-auto pb-4 md:mt-6 md:overflow-visible">
      {!current ? (
        <div className={GRID}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : current.teams.length === 0 ? (
        <p className="pt-12 text-center text-sm font-light text-ink/65">
          {current.failed
            ? "Couldn't load teams. Try again in a moment."
            : query
              ? "No teams match."
              : "No teams yet."}
        </p>
      ) : (
        <>
          <ul className={cn(GRID, "items-start")}>
            {current.teams.map((team) => (
              <TeamCard key={team.id} team={team} me={me} onOpen={onOpen} />
            ))}
          </ul>
          {current.teams.length < current.total && (
            <div className="mt-8 flex justify-center">
              <Button
                variant="outline"
                onClick={() => void showMore()}
                disabled={loadingMore}
                className="h-10 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
              >
                {loadingMore ? "Loading..." : "Show more"}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TeamCard({
  team,
  me,
  onOpen,
}: {
  team: DirectoryTeam;
  me: DirectoryMember | null;
  onOpen: (userId: string) => void;
}) {
  const members =
    me && me.team_id === team.id ? [me, ...team.members] : team.members;
  // Members without a card you can open only count.
  const unlisted = Math.max(0, team.size - members.length);

  return (
    <li className="rounded-xl bg-surface p-4 theme-light:border theme-light:border-ink/10">
      <div className="flex items-center gap-3">
        <Avatar className="size-10 border border-ink/15">
          {team.photo_url && (
            <AvatarImage src={team.photo_url} alt="" className="object-cover" />
          )}
          <AvatarFallback className="bg-ink/10 text-sm font-light text-ink">
            {initialsOf(team.name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate font-light text-ink">{team.name}</p>
          <p className="text-xs font-light text-ink/55">
            {team.size} {team.size === 1 ? "member" : "members"}
          </p>
        </div>
        {team.full && (
          <span className="shrink-0 rounded-full border border-ink/15 px-2.5 py-0.5 text-xs text-ink/65">
            Full
          </span>
        )}
      </div>
      {/* The tree hangs from the middle of the team photo, as on the profile. */}
      <ul className="mt-1 ml-5">
        {members.map((m) => (
          <li key={m.user_id} className={TEAM_BRANCH_CLASS}>
            <button
              type="button"
              onClick={() => onOpen(m.user_id)}
              className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-ink/5 focus-visible:bg-ink/5 focus-visible:outline-none"
            >
              <Avatar className="size-7">
                <AvatarImage
                  src={m.photo_thumb_url || m.photo_url || undefined}
                  alt=""
                  className="object-cover"
                />
                <AvatarFallback className="bg-ink/10 text-[0.625rem] text-ink">
                  {memberInitials(m)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 truncate text-sm text-ink">
                {memberName(m)}
                {m.user_id === me?.user_id && (
                  <span className="text-ink/55"> (you)</span>
                )}
              </span>
            </button>
          </li>
        ))}
        {unlisted > 0 && (
          <li className={TEAM_BRANCH_CLASS}>
            <div className="flex min-h-10 items-center gap-2.5 px-2 py-1">
              <Avatar className="size-7">
                <AvatarFallback className="bg-transparent text-[0.625rem] text-ink/55 outline outline-dashed outline-ink/25">
                  +{unlisted}
                </AvatarFallback>
              </Avatar>
              <span className="truncate text-xs font-light text-ink/55">
                Not in the directory
              </span>
            </div>
          </li>
        )}
      </ul>
    </li>
  );
}
