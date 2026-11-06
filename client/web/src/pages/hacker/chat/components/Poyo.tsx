import { cn } from "@/shared/lib/utils";

import { POYO_STILL_SRC, poyoSrc, type PoyoState } from "../poyo";
import { usePoyoCycle } from "../usePoyoCycle";

interface PoyoFigureProps {
  /** "still" is the static pose used for reduced motion. */
  state: PoyoState | "still";
  /** Faces left: the pack's walk faces right. */
  mirrored?: boolean;
  className?: string;
}

/** Poyo at the width the className gives him, keeping the 224:208 shape. */
export function PoyoFigure({ state, mirrored, className }: PoyoFigureProps) {
  return (
    <img
      src={state === "still" ? POYO_STILL_SRC : poyoSrc(state)}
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
 * with a cheer. */
export function IdlePoyo({
  className,
  greet,
}: {
  className?: string;
  greet?: boolean;
}) {
  const state = usePoyoCycle(true, greet);
  return <PoyoFigure state={state} className={className} />;
}
