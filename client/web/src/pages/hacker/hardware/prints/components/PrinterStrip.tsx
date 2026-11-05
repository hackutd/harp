import idleOnLight from "@/assets/printers/3d-printer-idle.webp";
import idleOnDark from "@/assets/printers/3d-printer-idle-dark.webp";
import printingOnLight from "@/assets/printers/3d-printer-printing.gif";
import printingOnDark from "@/assets/printers/3d-printer-printing-dark.gif";
import { useTheme } from "@/shared/hooks";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import { cn } from "@/shared/lib/utils";

import type { PrinterState } from "../types";
import { printerSummary } from "../utils";

const STATUS_LABELS: Record<PrinterState["status"], string> = {
  printing: "Printing",
  idle: "Free",
  offline: "Offline",
};

// Free is the good news, so it's green; busy reads amber; down is grey.
const STATUS_BADGES: Record<PrinterState["status"], string> = {
  printing: BADGE_COLORS.orange,
  idle: BADGE_COLORS.green,
  offline: BADGE_COLORS.neutral,
};

// The -dark art is drawn in white for the dark theme, the rest in black.
const ART = {
  dark: { idle: idleOnDark, printing: printingOnDark },
  light: { idle: idleOnLight, printing: printingOnLight },
};

interface PrinterStripProps {
  printers: PrinterState[];
  /** Printers running one of the team's prints, marked as theirs. */
  mine: Set<string>;
  /** Match artwork to the surface when it differs from the page theme. */
  artTheme?: keyof typeof ART;
  /** Small tooltip tiles; the surrounding header provides the summary. */
  compact?: boolean;
}

/** Every printer at the desk as a tile: printing, free or offline. */
export function PrinterStrip({
  printers,
  mine,
  artTheme,
  compact = false,
}: PrinterStripProps) {
  const theme = useTheme();
  const art = ART[artTheme ?? theme];

  if (printers.length === 0) {
    return (
      <p
        className={cn(
          "font-light text-ink/65",
          compact ? "text-xs" : "text-sm",
        )}
      >
        The print desk hasn&apos;t set up its printers yet.
      </p>
    );
  }

  return (
    <section
      aria-label={compact ? "3D Printers" : undefined}
      aria-labelledby={compact ? undefined : "printers-heading"}
      className="min-w-0"
    >
      {!compact && (
        <h2 id="printers-heading" className="text-sm font-light text-ink/65">
          {printerSummary(printers)}
        </h2>
      )}
      <ul
        className={cn(
          "grid",
          compact
            ? "grid-cols-6 gap-1"
            : "mt-3 grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-6",
        )}
      >
        {printers.map((p) => {
          const yours = mine.has(p.id);
          return (
            <li
              key={p.id}
              className={cn(
                "flex min-w-0 flex-col items-center text-center",
                compact ? "gap-0.5" : "gap-1.5",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("rounded-xl", compact ? "p-0.5" : "p-1")}
              >
                {p.status === "printing" ? (
                  <picture>
                    {/* A still printer for anyone who'd rather not have
                        something looping on the page. */}
                    <source
                      srcSet={art.idle}
                      media="(prefers-reduced-motion: reduce)"
                    />
                    <img
                      src={art.printing}
                      alt=""
                      className={cn(
                        "aspect-square w-full",
                        compact ? "max-w-9" : "max-w-14",
                      )}
                    />
                  </picture>
                ) : (
                  <img
                    src={art.idle}
                    alt=""
                    className={cn(
                      "aspect-square w-full",
                      compact ? "max-w-9" : "max-w-14",
                      p.status === "offline" && "opacity-35 grayscale",
                    )}
                  />
                )}
              </span>
              <span
                className={
                  compact ? "sr-only" : "w-full truncate text-xs text-ink/85"
                }
              >
                {p.name}
              </span>
              <span
                className={cn(
                  "rounded-full py-0.5 font-medium whitespace-nowrap",
                  compact ? "px-1 text-[10px]" : "px-2 text-[11px]",
                  STATUS_BADGES[p.status],
                )}
              >
                {yours ? (
                  <>
                    Yours<span className="sr-only">, printing</span>
                  </>
                ) : (
                  STATUS_LABELS[p.status]
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
