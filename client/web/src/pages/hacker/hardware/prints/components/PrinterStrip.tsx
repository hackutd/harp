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
}

/** Every printer at the desk as a tile: printing, free or offline. */
export function PrinterStrip({ printers, mine }: PrinterStripProps) {
  const art = ART[useTheme()];

  if (printers.length === 0) {
    return (
      <p className="text-sm font-light text-ink/65">
        The print desk hasn&apos;t set up its printers yet.
      </p>
    );
  }

  return (
    <section aria-labelledby="printers-heading" className="min-w-0">
      <h2 id="printers-heading" className="text-sm font-light text-ink/65">
        {printerSummary(printers)}
      </h2>
      {/* Six to a row, the desk's usual count; three on a narrow phone. */}
      <ul className="mt-3 grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-6">
        {printers.map((p) => {
          const yours = mine.has(p.id);
          return (
            <li
              key={p.id}
              className="flex min-w-0 flex-col items-center gap-1.5 text-center"
            >
              <span aria-hidden="true" className="rounded-xl p-1">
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
                      className="aspect-square w-full max-w-14"
                    />
                  </picture>
                ) : (
                  <img
                    src={art.idle}
                    alt=""
                    className={cn(
                      "aspect-square w-full max-w-14",
                      p.status === "offline" && "opacity-35 grayscale",
                    )}
                  />
                )}
              </span>
              <span className="w-full truncate text-xs text-ink/85">
                {p.name}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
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
