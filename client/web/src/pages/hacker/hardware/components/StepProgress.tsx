import { cn } from "@/shared/lib/utils";

/** How the bar reads: moving along, finished, needs a look, refused, or dropped. */
export type StepTone = "progress" | "done" | "warning" | "danger" | "muted";

const FILL: Record<StepTone, string> = {
  progress: "bg-tide",
  done: "bg-(--badge-green)",
  warning: "bg-(--portal-orange)",
  danger: "bg-(--portal-red)",
  muted: "bg-current/40",
};

interface StepProgressProps {
  steps: string[];
  /** Index of the step the request is on. */
  current: number;
  /** Where it stands, in words, over the bar. */
  label: string;
  tone: StepTone;
  /** Names each step under its segment; off where a card is too narrow. */
  names?: boolean;
}

/**
 * A square segmented bar, one segment per step filled through the current
 * one, with each step named under its segment.
 */
export function StepProgress({
  steps,
  current,
  label,
  tone,
  names = true,
}: StepProgressProps) {
  const columns = {
    gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
  };
  return (
    // Spans throughout, so it can sit inside a card's button.
    <span className="block">
      <span className="block text-sm font-medium">{label}</span>
      <span
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={current + 1}
        aria-valuetext={label}
        className="mt-2 grid gap-1"
        style={columns}
      >
        {steps.map((step, i) => (
          <span
            key={step}
            className={cn("h-1.5", i <= current ? FILL[tone] : "bg-current/15")}
          />
        ))}
      </span>
      {names && (
        <span aria-hidden="true" className="mt-1.5 grid gap-1" style={columns}>
          {steps.map((step, i) => (
            <span
              key={step}
              className={cn(
                "truncate text-[10px] leading-tight",
                i === current ? "font-medium" : "opacity-55",
              )}
            >
              {step}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
