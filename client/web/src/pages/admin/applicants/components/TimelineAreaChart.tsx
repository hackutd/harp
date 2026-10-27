import { Area, AreaChart, CartesianGrid, XAxis } from "recharts";

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

import type { ApplicationTimelinePoint, EventTimelinePoint } from "../types";

interface TimelineAreaChartProps {
  config: ChartConfig;
  series: (ApplicationTimelinePoint | EventTimelinePoint)[];
  xKey: string;
  formatX: (key: string) => string;
  className?: string;
}

export function TimelineAreaChart({
  config,
  series,
  xKey,
  formatX,
  className,
}: TimelineAreaChartProps) {
  const seriesKeys = Object.keys(config);
  return (
    <ChartContainer config={config} className={className}>
      <AreaChart data={series}>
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
          dataKey={xKey}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={formatX}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              labelFormatter={(value) => formatX(String(value))}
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
  );
}
