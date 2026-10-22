import { getLocalParts, toDateKey } from "@/shared/lib/datetime";

import type { ScheduleResponseItem } from "../api";
import { MS_PER_DAY } from "../constants";
import type { ScheduleDaySegment, ScheduleItem } from "../types";
import { MINUTES_PER_DAY } from "../utils";

function localMidnight(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function mapScheduleItemsToGrid(
  items: ScheduleResponseItem[],
  scheduleDays: Date[],
): ScheduleItem[] {
  const dayIndexByDateKey = new Map(
    scheduleDays.map((day, index) => [toDateKey(day), index]),
  );

  return items.flatMap((item) => {
    const startTime = new Date(item.start_time);
    const endTime = new Date(item.end_time);

    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
      return [];
    }

    const startParts = getLocalParts(startTime);
    const endParts = getLocalParts(endTime);

    const dayIndex = dayIndexByDateKey.get(startParts.dateKey);
    if (dayIndex === undefined) {
      return [];
    }

    // Count whole calendar days (rounded, so a DST shift doesn't skew it) so an
    // overnight event's end lands past MINUTES_PER_DAY on its start day's clock.
    const dayOffset = Math.round(
      (localMidnight(endTime).getTime() - localMidnight(startTime).getTime()) /
        MS_PER_DAY,
    );
    const startMinute = startParts.hour * 60 + startParts.minute;
    const endMinute =
      dayOffset * MINUTES_PER_DAY + endParts.hour * 60 + endParts.minute;

    if (endMinute <= startMinute) {
      return [];
    }

    return [
      {
        id: item.id,
        dayIndex,
        startMinute,
        endMinute,
        title: item.event_name,
        location: item.location,
        details: item.description,
        tags: item.tags ?? [],
      },
    ];
  });
}

/** Splits an event into one piece per day column it covers. */
export function toDaySegments(item: ScheduleItem): ScheduleDaySegment[] {
  const segments: ScheduleDaySegment[] = [];
  for (let offset = 0; offset * MINUTES_PER_DAY < item.endMinute; offset++) {
    const dayStart = offset * MINUTES_PER_DAY;
    segments.push({
      item,
      dayIndex: item.dayIndex + offset,
      startMinute: Math.max(item.startMinute - dayStart, 0),
      endMinute: Math.min(item.endMinute - dayStart, MINUTES_PER_DAY),
    });
  }
  return segments;
}

/**
 * Puts one day's segments into lanes so overlapping events never cover each
 * other: each segment takes the first lane that is free by its start.
 */
export function layoutDayLanes(segments: ScheduleDaySegment[]) {
  const sorted = [...segments].sort(
    (a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute,
  );
  const laneEnds: number[] = [];
  const placed = sorted.map((segment) => {
    let lane = laneEnds.findIndex((end) => end <= segment.startMinute);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = segment.endMinute;
    return { segment, lane };
  });
  return { placed, laneCount: laneEnds.length };
}
