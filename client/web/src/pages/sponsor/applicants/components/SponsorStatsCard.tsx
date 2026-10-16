import { IconMail, IconQrcode, IconUsersGroup } from "@tabler/icons-react";
import { memo } from "react";
import { Link } from "react-router";

import { SponsorTierBadge } from "@/components/SponsorTierBadge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";

import { SponsorLogo } from "../../_shared/SponsorLogo";
import type { SponsorApplicantStats, SponsorConfig } from "../types";

interface SponsorStatsCardProps {
  stats: SponsorApplicantStats | null;
  loading: boolean;
  config: SponsorConfig | null;
}

/**
 * The numbers above the applicant list, laid out like the admin overview's
 * stat row: the consented pool, the team's review progress, their stars and
 * the resumes on file, with the sponsor's logo on the left and who shares
 * the team's marks on the right.
 */
export const SponsorStatsCard = memo(function SponsorStatsCard({
  stats,
  loading,
  config,
}: SponsorStatsCardProps) {
  // A super admin previewing has no team, so team counts are shown as dashes.
  const hasTeam = !!config?.sponsor_id;
  const total = stats?.total ?? 0;
  const viewed = stats?.viewed ?? 0;
  const reviewedPct = total > 0 ? Math.round((viewed / total) * 100) : 0;

  const tiles: { label: string; value: string; hint: string }[] = [
    {
      label: "Shared with you",
      value: total.toLocaleString(),
      hint: "hackers who agreed to share their profile",
    },
    {
      label: "Viewed by your team",
      value: hasTeam
        ? `${viewed.toLocaleString()} / ${total.toLocaleString()}`
        : "—",
      hint: hasTeam
        ? `${reviewedPct}% · ${(total - viewed).toLocaleString()} to go`
        : "no team in preview",
    },
    {
      label: "Starred",
      value: hasTeam ? (stats?.starred ?? 0).toLocaleString() : "—",
      hint: hasTeam ? "starred by your team" : "no team in preview",
    },
    {
      label: "Resumes",
      value: (stats?.with_resume ?? 0).toLocaleString(),
      hint: "ready to download",
    },
  ];

  return (
    <Card className="shrink-0 overflow-hidden py-0">
      <CardHeader className="flex items-center gap-2 space-y-0 py-0 sm:flex-row">
        {/* Hidden while empty: SponsorLogo renders nothing when a logo
            fails, and the badge nothing without a tier. The cell is the
            logo's square, bleeding to the card's left edge, and holds its
            glow. Phones leave it out to keep the stats compact. */}
        {config && (
          <div className="relative isolate -ml-6 hidden shrink-0 flex-col items-center justify-center gap-1 self-stretch overflow-hidden px-4 py-2 has-[>*]:flex max-md:hidden! sm:border-r">
            <SponsorLogo
              sponsorId={config.sponsor_id}
              className="h-10 max-w-36"
              glow
            />
            <SponsorTierBadge tier={config.sponsor_tier} />
          </div>
        )}
        <dl className="grid w-full flex-1 grid-cols-2 self-stretch sm:grid-cols-4">
          {tiles.map((tile, i) => (
            <div
              key={tile.label}
              className={cn(
                "grid min-w-0 content-center gap-0.5 px-2 py-3 text-center",
                // Rules between stats: all but each row's first in the 2-column
                // phone grid, every one but the first in the single row.
                i % 2 !== 0 && "border-l",
                i > 0 && "sm:border-l",
              )}
            >
              <dt className="truncate text-xs text-muted-foreground">
                {tile.label}
              </dt>
              <dd className="truncate text-base font-semibold tabular-nums">
                {loading && !stats ? (
                  <Skeleton className="mx-auto h-6 w-14" />
                ) : (
                  tile.value
                )}
              </dd>
              {tile.label === "Viewed by your team" && hasTeam ? (
                <dd className="mx-auto mt-1 h-1 w-full max-w-32 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${reviewedPct}%` }}
                  />
                </dd>
              ) : null}
              <dd className="truncate text-[11px] text-muted-foreground">
                {loading && !stats ? "" : tile.hint}
              </dd>
            </div>
          ))}
        </dl>
        {config && hasTeam && (
          <div className="hidden shrink-0 flex-col gap-2 py-2 sm:ml-auto sm:flex">
            <BoothQrButton />
            <AccessPill config={config} />
          </div>
        )}
      </CardHeader>
    </Card>
  );
});

/** The booth table QR: hackers who scan it can share their profile here. */
function BoothQrButton() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" className="shrink-0" asChild>
          <Link to="/sponsor/booth-qr">
            <IconQrcode className="size-4" />
            Booth QR
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>QR for your booth</TooltipContent>
    </Tooltip>
  );
}

/** Who else sees this team's stars, viewed marks and notes. */
function AccessPill({ config }: { config: SponsorConfig }) {
  const shared = !!config.access_domain;
  const Icon = shared ? IconUsersGroup : IconMail;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex shrink-0 cursor-default items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm font-light">
          <Icon className="size-4 text-muted-foreground" />
          <span className="truncate">
            {shared
              ? `Team: anyone @${config.access_domain}`
              : "Team: you only"}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {shared
          ? "Stars, viewed marks and notes are shared across your domain"
          : `Only ${config.access_email} can sign in; ask the organizers to add colleagues`}
      </TooltipContent>
    </Tooltip>
  );
}
