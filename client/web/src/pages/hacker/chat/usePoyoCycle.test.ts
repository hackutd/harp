import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { POYO_IDLE_VARIANTS } from "./poyo";
import { usePoyoCycle } from "./usePoyoCycle";

vi.mock("./poyo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./poyo")>()),
  preloadPoyo: () => Promise.resolve(),
}));

describe("usePoyoCycle poke", () => {
  it("plays a variation, never the one already playing", async () => {
    const { result } = renderHook(() => usePoyoCycle(true));
    expect(result.current[0]).toBe("idle");

    await act(async () => result.current[1]());
    const first = result.current[0];
    expect(POYO_IDLE_VARIANTS).toContain(first);

    await act(async () => result.current[1]());
    expect(POYO_IDLE_VARIANTS).toContain(result.current[0]);
    expect(result.current[0]).not.toBe(first);
  });

  it("does nothing while inactive", async () => {
    const { result } = renderHook(() => usePoyoCycle(false));
    await act(async () => result.current[1]());
    expect(result.current[0]).toBe("idle");
  });
});
