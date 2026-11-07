import { useCallback, useEffect, useRef, useState } from "react";

import {
  nextPoyoStep,
  POYO_IDLE_STEP,
  POYO_LOOP_MS,
  type PoyoState,
  type PoyoStep,
  prefersReducedMotion,
  preloadPoyo,
} from "./poyo";

/**
 * Cycles Poyo through plain idle and random variations while `active`.
 * With `greet`, he cheers once first, as soon as that animation has loaded.
 * The state is "still" under reduced motion, where nothing should move.
 * `poke` plays a random variation now, then the cycle carries on from it.
 */
export function usePoyoCycle(
  active: boolean,
  greet = false,
): [PoyoState | "still", () => void] {
  const [reduced] = useState(prefersReducedMotion);
  const [step, setStep] = useState<PoyoStep>(POYO_IDLE_STEP);
  const lastVariant = useRef<PoyoState | null>(null);

  useEffect(() => {
    if (!active || !greet || reduced) return;
    let cancelled = false;
    void preloadPoyo("cheer").then(() => {
      if (cancelled) return;
      lastVariant.current = "cheer";
      setStep({ state: "cheer", durationMs: POYO_LOOP_MS.cheer });
    });
    return () => {
      cancelled = true;
    };
  }, [active, greet, reduced]);

  useEffect(() => {
    if (!active || reduced) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const next = nextPoyoStep(step.state, lastVariant.current);
      if (next.state !== "idle") lastVariant.current = next.state;
      void preloadPoyo(next.state).then(() => {
        if (!cancelled) setStep(next);
      });
    }, step.durationMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, reduced, step]);

  const poke = useCallback(() => {
    if (!active || reduced) return;
    // From "idle" it always picks a variation, never the one playing now.
    const next = nextPoyoStep("idle", lastVariant.current);
    lastVariant.current = next.state;
    void preloadPoyo(next.state).then(() => setStep(next));
  }, [active, reduced]);

  return [reduced ? "still" : step.state, poke];
}
