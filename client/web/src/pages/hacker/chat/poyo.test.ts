import { describe, expect, it } from "vitest";

import {
  nextPoyoStep,
  POYO_IDLE_STEP,
  POYO_IDLE_VARIANTS,
  POYO_LOOP_MS,
} from "./poyo";

describe("nextPoyoStep", () => {
  it("goes back to plain idle after any variation", () => {
    expect(nextPoyoStep("blush", "blush")).toEqual(POYO_IDLE_STEP);
    expect(nextPoyoStep("wave", null)).toEqual(POYO_IDLE_STEP);
  });

  it("picks a variation after plain idle, never the one just played", () => {
    const first = POYO_IDLE_VARIANTS[0];
    for (const r of [0, 0.3, 0.6, 0.999]) {
      const step = nextPoyoStep("idle", first, () => r);
      expect(POYO_IDLE_VARIANTS).toContain(step.state);
      expect(step.state).not.toBe(first);
    }
  });

  it("plays a short variation twice and a long one once", () => {
    const squint = nextPoyoStep(
      "idle",
      null,
      () => POYO_IDLE_VARIANTS.indexOf("squint") / POYO_IDLE_VARIANTS.length,
    );
    expect(squint).toEqual({
      state: "squint",
      durationMs: POYO_LOOP_MS.squint * 2,
    });

    const lookAround = nextPoyoStep("idle", null, () => 0);
    expect(lookAround).toEqual({
      state: "look-around",
      durationMs: POYO_LOOP_MS["look-around"],
    });
  });
});
