import { cn } from "@/shared/lib/utils";

// Round frosted buttons for the hardware page's corner: requests, print and
// cart.
export const CORNER_BUTTON =
  "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-ink/5 text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] backdrop-blur-md backdrop-saturate-150 transition-colors hover:bg-ink/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 disabled:opacity-40 data-[state=open]:bg-ink/10";

// The directory's columns and one step past, for polaroid cards: the
// hardware catalog and the requests page share it.
export const ITEM_GRID =
  "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[1800px]:grid-cols-7";

export const COUNT_BADGE =
  "absolute -top-1 -right-1 min-w-5 rounded-full bg-tide px-1.5 text-center text-[11px] leading-5 text-white tabular-nums";

// Same chips as the directory's filters: a picked one is solid tide.
const CHIP_BASE =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-light transition-colors";

export const chipClass = (selected: boolean) =>
  cn(
    CHIP_BASE,
    selected
      ? "border-transparent bg-tide text-white hover:bg-tide-hover"
      : "border-ink/10 text-ink/65 hover:text-ink",
  );
