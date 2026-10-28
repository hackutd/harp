import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ScheduleItem } from "../types";
import { useScheduleEventCard } from "./useScheduleEventCard";

const item = (id: string): ScheduleItem => ({
  id,
  dayIndex: 0,
  startMinute: 600,
  endMinute: 660,
  title: id,
  location: "",
  details: "",
  tags: [],
});

describe("useScheduleEventCard selectEvent", () => {
  it("pins a preview, closes the selected event, and switches events", () => {
    const { result } = renderHook(() => useScheduleEventCard(false));
    const a = item("a");

    act(() => result.current.hoverStart(a));
    act(() => result.current.selectEvent(a));
    expect(result.current.composerSession?.pinned).toBe(true);

    act(() => result.current.selectEvent(a));
    expect(result.current.composerSession).toBeNull();

    act(() => result.current.selectEvent(a));
    act(() => result.current.selectEvent(item("b")));
    expect(result.current.composerSession).toMatchObject({
      itemID: "b",
      pinned: true,
    });
  });
});
