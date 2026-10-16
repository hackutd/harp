import { memo, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/lib/utils";

import {
  buildEventSeries,
  buildTimelineSeries,
  formatDayKey,
  formatHourKey,
  type TimelineRange,
  todayKey,
} from "../timeline";
import type {
  ApplicationStats,
  ApplicationTimelinePoint,
  EventTimeline,
  EventTimelinePoint,
  FilterMode,
} from "../types";

// shadcn's default chart blues; the portal's --chart-* tokens are brand colours.
const LIGHT_BLUE = "oklch(0.809 0.105 251.813)";
const BLUE = "oklch(0.623 0.214 259.815)";

const applicationChartConfig = {
  started: { label: "Started", color: LIGHT_BLUE },
  submitted: { label: "Submitted", color: BLUE },
} satisfies ChartConfig;

const eventChartConfig = {
  other_scans: { label: "Other scans", color: LIGHT_BLUE },
  check_ins: { label: "Check-ins", color: BLUE },
} satisfies ChartConfig;

const RANGE_OPTIONS: { value: TimelineRange; label: string }[] = [
  { value: "90d", label: "Last 3 months" },
  { value: "30d", label: "Last 30 days" },
  { value: "7d", label: "Last 7 days" },
];

const CHART_HEIGHT = "h-[170px]";

interface ApplicationsOverviewProps {
  /** Status mode shows applications; event mode shows RSVPs and attendance. */
  mode: FilterMode;
  stats: ApplicationStats | null;
  statsLoading: boolean;
  points: ApplicationTimelinePoint[];
  timeZone: string;
  loading: boolean;
  error: string | null;
  eventTimeline: {
    data: EventTimeline | null;
    loading: boolean;
    error: string | null;
  };
}

export const ApplicationsOverview = memo(function ApplicationsOverview({
  mode,
  points,
  timeZone,
  loading,
  error,
  stats,
  statsLoading,
  eventTimeline,
}: ApplicationsOverviewProps) {
  const [timeRange, setTimeRange] = useState<TimelineRange>("30d");
  const isEvent = mode === "event";

  const today = todayKey(timeZone);
  const applicationSeries = useMemo(
    () =>
      buildTimelineSeries(points, {
        range: timeRange,
        cumulative: false,
        today,
      }),
    [points, timeRange, today],
  );
  const eventData = eventTimeline.data;
  const eventSeries = useMemo(
    () =>
      eventData
        ? buildEventSeries(
            eventData.timeline,
            eventData.start_date,
            eventData.end_date,
          )
        : [],
    [eventData],
  );

  const kpis = isEvent
    ? [
        { label: "Confirmed", value: stats?.rsvp_confirmed ?? 0 },
        { label: "RSVP pending", value: stats?.rsvp_pending ?? 0 },
        { label: "Declined", value: stats?.rsvp_declined ?? 0 },
        { label: "Checked in", value: stats?.checked_in ?? 0 },
        { label: "No-shows", value: stats?.no_shows ?? 0 },
      ]
    : [
        { label: "Total", value: stats?.total_applications ?? 0 },
        {
          label: "Submitted",
          value: (stats?.total_applications ?? 0) - (stats?.draft ?? 0),
        },
        { label: "Pending review", value: stats?.submitted ?? 0 },
        { label: "Accepted", value: stats?.accepted ?? 0 },
        {
          label: "Acceptance rate",
          value: `${(stats?.acceptance_rate ?? 0).toFixed(1)}%`,
        },
      ];

  const chart: {
    config: ChartConfig;
    series: (ApplicationTimelinePoint | EventTimelinePoint)[];
    xKey: string;
    formatX: (key: string) => string;
    loading: boolean;
    error: string | null;
    empty: string;
  } = isEvent
    ? {
        config: eventChartConfig,
        series: eventSeries,
        xKey: "hour",
        formatX: formatHourKey,
        loading: eventTimeline.loading,
        error: eventTimeline.error,
        empty: "No scans yet",
      }
    : {
        config: applicationChartConfig,
        series: applicationSeries,
        xKey: "date",
        formatX: formatDayKey,
        loading,
        error,
        empty: "No applications yet",
      };
  const seriesKeys = Object.keys(chart.config);

  return (
    <Card className="pt-0 pb-3">
      <CardHeader className="flex items-center gap-2 space-y-0 border-b py-0 sm:flex-row [.border-b]:pb-0">
        <dl className="grid w-full flex-1 grid-cols-3 self-stretch sm:grid-cols-5">
          {kpis.map((kpi, i) => (
            <div
              key={kpi.label}
              className={cn(
                "grid min-w-0 content-center gap-0.5 px-2 py-2.5 text-center",
                // Rules between stats: all but each row's first in the 3-column
                // phone grid, every one but the first in the single row.
                i % 3 !== 0 && "border-l",
                i > 0 && "sm:border-l",
              )}
            >
              <dt className="truncate text-xs text-muted-foreground">
                {kpi.label}
              </dt>
              <dd className="truncate text-base font-semibold tabular-nums">
                {statsLoading ? (
                  <Skeleton className="mx-auto h-6 w-14" />
                ) : (
                  kpi.value
                )}
              </dd>
            </div>
          ))}
        </dl>
        {/* The event chart always spans the hackathon, so it has no range. */}
        {!isEvent && (
          <Select
            value={timeRange}
            onValueChange={(v) => setTimeRange(v as TimelineRange)}
          >
            <SelectTrigger
              className="hidden w-36 cursor-pointer bg-card font-light sm:ml-auto sm:flex"
              aria-label="Select a time range"
            >
              <SelectValue placeholder="Last 30 days" />
            </SelectTrigger>
            {/* Drops below the trigger, like the filter dropdown (FilterTabs),
                rather than overlaying it, at the trigger's width. The trigger's
                fixed width fits the longest label, "Last 3 months". */}
            <SelectContent
              position="popper"
              align="end"
              matchTriggerHeight={false}
              className="w-(--radix-select-trigger-width) min-w-0"
            >
              {RANGE_OPTIONS.map((option) => (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  className="font-light focus:bg-admin-panel data-[state=checked]:bg-admin-panel"
                >
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </CardHeader>
      <CardContent className="px-2 pt-2 sm:px-6 sm:pt-3">
        {chart.loading ? (
          <Skeleton className={`${CHART_HEIGHT} w-full`} />
        ) : chart.error || chart.series.length === 0 ? (
          <div
            className={`flex ${CHART_HEIGHT} items-center justify-center text-sm text-muted-foreground`}
          >
            {chart.error ?? chart.empty}
          </div>
        ) : (
          <div className="relative">
            <ul className="absolute top-1 left-1 z-10 flex items-center gap-3 rounded-md border bg-background/60 px-2.5 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-md">
              {seriesKeys.map((key) => (
                <li key={key} className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-[2px]"
                    style={{ backgroundColor: chart.config[key].color }}
                  />
                  {chart.config[key].label}
                </li>
              ))}
            </ul>
            <ChartContainer
              config={chart.config}
              className={`aspect-auto ${CHART_HEIGHT} w-full`}
            >
              <AreaChart data={chart.series}>
                <defs>
                  {seriesKeys.map((key) => (
                    <linearGradient
                      key={key}
                      id={`fill-${key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor={`var(--color-${key})`}
                        stopOpacity={0.8}
                      />
                      <stop
                        offset="95%"
                        stopColor={`var(--color-${key})`}
                        stopOpacity={0.1}
                      />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey={chart.xKey}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={32}
                  tickFormatter={chart.formatX}
                />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(value) => chart.formatX(String(value))}
                      indicator="dot"
                    />
                  }
                />
                {/* Not stacked: the two series count different events, so a
                  stacked total would mean nothing. */}
                {seriesKeys.map((key) => (
                  <Area
                    key={key}
                    dataKey={key}
                    type="monotone"
                    fill={`url(#fill-${key})`}
                    stroke={`var(--color-${key})`}
                  />
                ))}
              </AreaChart>
            </ChartContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
