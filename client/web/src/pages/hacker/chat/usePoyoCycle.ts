import { useEffect, useRef, useState } from "react";

import {
  nextPoyoStep,
  POYO_IDLE_STEP,
  type PoyoState,
  type PoyoStep,
  prefersReducedMotion,
  preloadPoyo,
} from "./poyo";

/**
 * Cycles Poyo through plain idle and random variations while `active`.
 * Returns "still" under reduced motion, where nothing should move.
 */
export function usePoyoCycle(active: boolean): PoyoState | "still" {
  const [reduced] = useState(prefersReducedMotion);
  const [step, setStep] = useState<PoyoStep>(POYO_IDLE_STEP);
  const lastVariant = useRef<PoyoState | null>(null);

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

  return reduced ? "still" : step.state;
}
