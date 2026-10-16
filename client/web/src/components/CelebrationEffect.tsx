import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";

import { fireSubmitConfetti } from "./confetti";

interface CelebrationEffectProps {
  /** Unique key for localStorage dedup — e.g. app.id */
  id: string;
  /** Which event triggered this (acceptance plays the ticket instead) */
  type: "submit";
}

const STORAGE_PREFIX = "harp-confetti";

function getStorageKey(type: string, id: string): string {
  return `${STORAGE_PREFIX}:${type}:${id}`;
}

function hasFired(type: string, id: string): boolean {
  try {
    return localStorage.getItem(getStorageKey(type, id)) === "true";
  } catch {
    return false;
  }
}

function markFired(type: string, id: string): void {
  try {
    localStorage.setItem(getStorageKey(type, id), "true");
  } catch {
    // localStorage unavailable — skip persistence
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Reduced-motion fallback: a bold static "Submitted" badge for 1.5s. */
function ReducedMotionCelebration({ onComplete }: { onComplete: () => void }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setVisible(false), 1500);
    const doneTimer = setTimeout(() => onComplete(), 2000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [onComplete]);

  return (
    <div
      className={cn(
        "animate-celebration-fade-in pointer-events-none fixed inset-0 z-50 flex items-center justify-center transition-all duration-500",
        visible ? "scale-100 opacity-100" : "scale-90 opacity-0",
      )}
    >
      <div className="flex items-center gap-3 rounded-full bg-surface px-6 py-3 text-base font-semibold text-ink">
        ✓ Submitted
      </div>
    </div>
  );
}

export function CelebrationEffect({ id, type }: CelebrationEffectProps) {
  const fired = useRef(false);
  // Decide once whether the reduced-motion badge should show. This is the same
  // dedup gate as the confetti (skip if already fired for this id/type), computed
  // from read-only checks so it can run during render without side effects.
  const [showBadge, setShowBadge] = useState(
    () => !hasFired(type, id) && prefersReducedMotion(),
  );
  const hideBadge = useCallback(() => setShowBadge(false), []);

  useEffect(() => {
    if (fired.current) return;
    if (hasFired(type, id)) return;

    fired.current = true;
    markFired(type, id);

    // Reduced motion renders the static badge instead of firing confetti; its
    // visibility was already decided by the initializer above.
    if (prefersReducedMotion()) return;

    fireSubmitConfetti();
  }, [type, id]);

  if (showBadge) {
    return <ReducedMotionCelebration onComplete={hideBadge} />;
  }

  return null;
}
