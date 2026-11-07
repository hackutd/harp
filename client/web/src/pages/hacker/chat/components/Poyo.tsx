import { useEffect, useState } from "react";

import { cn } from "@/shared/lib/utils";

import {
  POYO_SAD_MS,
  POYO_SAD_SRC,
  POYO_STILL_SRC,
  POYO_WALK_MS,
  poyoSrc,
  type PoyoState,
  prefersReducedMotion,
  preloadPoyo,
} from "../poyo";
import { usePoyoCycle } from "../usePoyoCycle";

interface PoyoFigureProps {
  /** "still" is the static pose used for reduced motion; "sad" is his
   * blocked pose. */
  state: PoyoState | "still" | "sad";
  /** Faces left: the pack's walk faces right. */
  mirrored?: boolean;
  className?: string;
}

/** Poyo at the width the className gives him, keeping the 224:208 shape. */
export function PoyoFigure({ state, mirrored, className }: PoyoFigureProps) {
  return (
    <img
      src={
        state === "still"
          ? POYO_STILL_SRC
          : state === "sad"
            ? POYO_SAD_SRC
            : poyoSrc(state)
      }
      alt=""
      aria-hidden
      draggable={false}
      width={224}
      height={208}
      className={cn(
        "pointer-events-none aspect-[224/208] h-auto w-full select-none",
        mirrored && "-scale-x-100",
        className,
      )}
    />
  );
}

/** Poyo idling at whatever width the className gives him; `greet` opens
 * with a cheer. Clicking him plays a random motion. */
export function IdlePoyo({
  className,
  greet,
}: {
  className?: string;
  greet?: boolean;
}) {
  const [state, poke] = usePoyoCycle(true, greet);
  return (
    // Decorative: the figure is aria-hidden, so the click is a pointer-only extra.
    <span
      aria-hidden
      onClick={poke}
      className={cn("block", state !== "still" && "cursor-pointer", className)}
    >
      <PoyoFigure state={state} />
    </span>
  );
}

type Leaving = "sad" | "walking" | "gone";

/**
 * Poyo stands there sad, then walks off to the left and stays gone. With
 * reduced motion he just stays, sad. The className sizes the space he
 * leaves behind, which is kept so the bubble beside him doesn't move.
 */
export function LeavingPoyo({ className }: { className?: string }) {
  const [reducedMotion] = useState(prefersReducedMotion);
  const [phase, setPhase] = useState<Leaving>("sad");

  useEffect(() => {
    if (reducedMotion || phase === "gone") return;
    if (phase === "sad") void preloadPoyo("walk");
    const timer = setTimeout(
      () => setPhase(phase === "sad" ? "walking" : "gone"),
      phase === "sad" ? POYO_SAD_MS : POYO_WALK_MS,
    );
    return () => clearTimeout(timer);
  }, [phase, reducedMotion]);

  return (
    <span aria-hidden className={cn("block", className)}>
      {/* The slide sits on a wrapper: on the mirrored figure itself it
          would run after the flip and carry him right. */}
      {phase !== "gone" && (
        <span
          className={cn(
            "block",
            phase === "walking" && "animate-poyo-walk-off",
          )}
        >
          <PoyoFigure
            state={phase === "walking" ? "walk" : "sad"}
            mirrored={phase === "walking"}
          />
        </span>
      )}
    </span>
  );
}
