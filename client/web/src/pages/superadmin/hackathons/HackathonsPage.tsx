import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";

import type { Hackathon } from "./api";
import { fetchHackathons } from "./api";
import { formatHackathonDates } from "./utils";

export default function HackathonsPage() {
  const [hackathons, setHackathons] = useState<Hackathon[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHackathons(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) setHackathons(res.data.hackathons);
      else errorAlert(res);
    });
    return () => controller.abort();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <h1 className="shrink-0 text-xl font-light tracking-tight">Hackathons</h1>

      <Card>
        <CardHeader>
          <CardTitle>Every hackathon</CardTitle>
          <CardDescription>
            Each hackathon keeps its own data. The current one is what hackers,
            sponsors and admins see. Names and dates come from each
            hackathon&apos;s settings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hackathons ? (
            <ul className="divide-y rounded-lg border">
              {hackathons.map((h) => (
                <li key={h.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {h.name || "Untitled hackathon"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatHackathonDates(h.start_date, h.end_date)}
                    </p>
                  </div>
                  {h.is_current && <Badge className="shrink-0">Current</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <Skeleton className="h-16" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
