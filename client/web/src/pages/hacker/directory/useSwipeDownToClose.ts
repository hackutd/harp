import { type TouchEvent, useRef } from "react";

// How far (px) a panel must be pulled down to close.
export const CLOSE_DISTANCE = 80;

/**
 * Touch handlers that let a bottom panel be pulled down to close. The panel
 * follows the finger, then closes past CLOSE_DISTANCE or springs back. A pull
 * that starts in a text field, or on a panel scrolled away from its top, is
 * (or on a scroller inside it) left alone. The offset is set on the element directly, so a drag never
 * re-renders, and it is kept on close so the exit slides on from there (the
 * exit animates `translate`, which stacks with this `transform`).
 */
export function useSwipeDownToClose(onClose: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const offset = useRef(0);

  const springBack = (el: HTMLElement) => {
    el.style.transition = "transform 200ms ease-out";
    el.style.transform = "";
  };

  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const el = e.currentTarget;
      const inField = (e.target as Element).closest("input, textarea, select");
      const touch = e.touches[0];
      // The panel or any scroller inside it, from the touched element up.
      let scrolled = false;
      for (let n = e.target as Element | null; n; n = n.parentElement) {
        if (n.scrollTop > 0) scrolled = true;
        if (n === el) break;
      }
      start.current =
        inField || scrolled ? null : { x: touch.clientX, y: touch.clientY };
      offset.current = 0;
      el.style.transition = "none";
    },
    onTouchMove: (e: TouchEvent<HTMLElement>) => {
      const s = start.current;
      if (!s) return;
      const touch = e.touches[0];
      const dy = touch.clientY - s.y;
      // Sideways swipes (chip rows) are not pulls.
      if (Math.abs(touch.clientX - s.x) > Math.abs(dy)) return;
      offset.current = Math.max(0, dy);
      e.currentTarget.style.transform = offset.current
        ? `translateY(${offset.current}px)`
        : "";
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      if (!start.current) return;
      start.current = null;
      if (offset.current > CLOSE_DISTANCE) onClose();
      else springBack(e.currentTarget);
    },
    onTouchCancel: (e: TouchEvent<HTMLElement>) => {
      start.current = null;
      springBack(e.currentTarget);
    },
  };
}
