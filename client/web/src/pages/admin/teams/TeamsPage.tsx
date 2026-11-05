import { useEffect, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SearchBar } from "@/pages/admin/_shared";
import { initialsOf, inviteeName, memberName } from "@/shared/lib/teams";

import { useTeamsAdminStore } from "./store";

/** Every team, largest first, searched by team name or a member. */
export default function TeamsPage() {
  const teams = useTeamsAdminStore((s) => s.teams);
  const loading = useTeamsAdminStore((s) => s.loading);
  const load = useTeamsAdminStore((s) => s.load);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    void load(query, controller.signal);
    return () => controller.abort();
  }, [load, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">
          Teams
          {!loading && (
            <span className="ml-2 text-sm text-muted-foreground">
              {teams.length}
            </span>
          )}
        </h1>
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search by team, name or email"
        />
      </div>

      <Card className="min-h-0 flex-1 overflow-y-auto py-0">
        {loading && teams.length === 0 ? (
          <div className="space-y-2 p-3">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : teams.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {query ? "No teams match that search." : "No teams yet."}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Team</TableHead>
                <TableHead>Members</TableHead>
                <TableHead>Invited</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {teams.map((team) => (
                <TableRow key={team.id} className="align-top">
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="size-9">
                        {team.photo_url && (
                          <AvatarImage
                            src={team.photo_url}
                            alt=""
                            className="object-cover"
                          />
                        )}
                        <AvatarFallback>{initialsOf(team.name)}</AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="font-medium">{team.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {team.members.length}{" "}
                          {team.members.length === 1 ? "person" : "people"}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ul className="space-y-1">
                      {team.members.map((m) => (
                        <li
                          key={m.user_id}
                          className="flex flex-wrap items-center gap-x-2"
                        >
                          <span>{memberName(m)}</span>
                          <span className="text-xs text-muted-foreground">
                            {m.email}
                          </span>
                          {m.checked_in && (
                            <Badge variant="secondary" className="text-xs">
                              Checked in
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {team.invites.length === 0
                      ? "—"
                      : team.invites.map(inviteeName).join(", ")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
