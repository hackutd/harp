import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAdjacentSelection } from "./use-adjacent-selection";
import { useDebouncedChange } from "./use-debounced-change";

describe("useDebouncedChange", () => {
  it("skips mount and fires once after the value settles", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const { rerender } = renderHook(
      ({ v }) => useDebouncedChange(v, 500, onChange),
      { initialProps: { v: "" } },
    );
    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).not.toHaveBeenCalled();

    rerender({ v: "a" });
    act(() => vi.advanceTimersByTime(300));
    rerender({ v: "ab" });
    act(() => vi.advanceTimersByTime(499));
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("ab");
    vi.useRealTimers();
  });
});

describe("useAdjacentSelection", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it.each<[string | null, boolean, boolean]>([
    ["a", false, true],
    ["b", true, true],
    ["c", true, false],
    ["missing", false, false],
    [null, false, false],
  ])("selected %s → canPrevious %s, canNext %s", (id, prev, next) => {
    const { result } = renderHook(() =>
      useAdjacentSelection(items, id, vi.fn()),
    );
    expect(result.current.canPrevious).toBe(prev);
    expect(result.current.canNext).toBe(next);
  });

  it("selects the neighbours and does nothing at the ends", () => {
    const select = vi.fn();
    const { result, rerender } = renderHook(
      ({ id }) => useAdjacentSelection(items, id, select),
      { initialProps: { id: "b" } },
    );
    result.current.onPrevious();
    result.current.onNext();
    expect(select.mock.calls).toEqual([["a"], ["c"]]);

    rerender({ id: "c" });
    result.current.onNext();
    expect(select).toHaveBeenCalledTimes(2);
  });
});
