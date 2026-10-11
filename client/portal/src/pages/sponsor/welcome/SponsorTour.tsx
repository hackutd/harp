import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";

export interface TourStep {
  /** CSS selector of the element to point at; the first match is used. */
  target: string;
  title: string;
  body: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}

// Space between the target and the spotlight's edge.
const PAD = 6;
// How long a step waits for its target to render (the page may still be
// loading) before it is skipped, e.g. the star when nobody is listed.
const WAIT_MS = 3000;

function visibleTarget(selector: string): Element | null {
  const el = document.querySelector(selector);
  const rect = el?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0 ? el! : null;
}

function sameRect(a: DOMRect, b: DOMRect) {
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height
  );
}

/**
 * Spotlights real controls on the page one at a time, each with a card
 * saying what it does. Steps whose target is missing or hidden (a collapsed
 * mobile sidebar, an empty table) are skipped.
 */
export function SponsorTour({
  steps,
  onDone,
}: {
  steps: TourStep[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [found, setFound] = useState<{ index: number; rect: DOMRect }>();
  // Which way to skip a missing step: onward after Next, back after Back.
  const direction = useRef(1);
  const step = steps[index];

  useEffect(() => {
    let frame = 0;
    let seen = false;
    const started = Date.now();
    // Follows the target every frame, so the spotlight keeps up with
    // scrolling, resizing and the page settling as data loads.
    const track = () => {
      const el = visibleTarget(step.target);
      if (el) {
        if (!seen) el.scrollIntoView({ block: "nearest", inline: "nearest" });
        seen = true;
        const rect = el.getBoundingClientRect();
        setFound((prev) =>
          prev?.index === index && sameRect(prev.rect, rect)
            ? prev
            : { index, rect },
        );
      } else if (!seen && Date.now() - started > WAIT_MS) {
        let next = index + direction.current;
        // Nothing to go back to: turn around to where Back came from.
        if (next < 0) {
          direction.current = 1;
          next = index + 1;
        }
        if (next >= steps.length) onDone();
        else setIndex(next);
        return;
      }
      frame = requestAnimationFrame(track);
    };
    frame = requestAnimationFrame(track);
    return () => cancelAnimationFrame(frame);
  }, [index, step, steps.length, onDone]);

  const go = (delta: 1 | -1) => {
    direction.current = delta;
    if (index + delta >= steps.length) onDone();
    else setIndex(index + delta);
  };

  // Blocks clicks on the page underneath while the tour runs.
  const blocker = <div className="fixed inset-0 z-50" aria-hidden />;
  if (found?.index !== index) return blocker;

  const { rect } = found;
  const last = index === steps.length - 1;

  return (
    <Popover open>
      {blocker}
      <PopoverAnchor asChild>
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 rounded-md shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] ring-2 ring-primary transition-all duration-200"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        side={step.side ?? "bottom"}
        sideOffset={PAD + 6}
        aria-label={step.title}
        className="z-[60] w-80"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={onDone}
      >
        <p className="text-xs text-muted-foreground">
          {index + 1} of {steps.length}
        </p>
        <h2 className="mt-1 font-medium">{step.title}</h2>
        <div className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {step.body}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!last && (
            <Button variant="ghost" size="sm" onClick={onDone}>
              Skip tour
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            {index > 0 && (
              <Button variant="outline" size="sm" onClick={() => go(-1)}>
                Back
              </Button>
            )}
            <Button size="sm" onClick={() => go(1)}>
              {last ? "Done" : "Next"}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
