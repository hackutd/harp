import { type ReactNode, useRef, useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/shared/lib/utils";

import type { DirectoryMember } from "../types";
import { useSwipeDownToClose } from "../useSwipeDownToClose";
import { memberName } from "../utils";
import { MemberActions, MemberDetails } from "./MemberDialog";
import { Polaroid } from "./Polaroid";

export interface FeedItem {
  member: DirectoryMember;
  tag?: string;
  faded?: boolean;
  tour?: string;
}

interface SwipeDeckProps {
  items: FeedItem[];
  userId: string | undefined;
  organizer: boolean;
  connectBlock: "hidden" | "incomplete" | null;
  /** Shown once every card has been swiped, e.g. paging. */
  footer?: ReactNode;
  className?: string;
}

// How far (px) a card must be dragged to count as a swipe.
const SWIPE_THRESHOLD = 80;
// Cards drawn under the top one, so the pile reads as a stack.
const STACK_DEPTH = 2;

/**
 * Explore, the phone directory: a stack of cards, one person on top. Swiping
 * left (or the left arrow key) moves to the next person; tapping or swiping
 * right opens a sheet with the rest of their card and the connect button. The
 * sheet doesn't focus the note box on open, so the keyboard stays down until
 * it's tapped.
 */
export function SwipeDeck({
  items,
  userId,
  organizer,
  connectBlock,
  footer,
  className,
}: SwipeDeckProps) {
  const [index, setIndex] = useState(0);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // Set by a drag, so the click that follows it doesn't also open the sheet.
  const dragged = useRef(false);
  const [dx, setDx] = useState(0);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  // Pulling the connect sheet down closes it.
  const swipe = useSwipeDownToClose(() => setConnectingId(null));
  // Looked up on each render, so the sheet follows the store after connecting.
  const connecting =
    items.find((i) => i.member.user_id === connectingId)?.member ?? null;
  const top = items[index];

  const next = () => {
    if (!top) return;
    setLeavingId(top.member.user_id);
    setIndex((i) => i + 1);
  };

  const endDrag = (release: boolean) => {
    if (release && dx < -SWIPE_THRESHOLD) next();
    else if (release && dx > SWIPE_THRESHOLD && top)
      setConnectingId(top.member.user_id);
    start.current = null;
    setDx(0);
  };

  // The departing card stays drawn on top while it flies off to the left.
  const leaving = items.findIndex((i) => i.member.user_id === leavingId);
  const shown = items
    .map((item, i) => ({ item, depth: i - index }))
    .filter(
      ({ depth }, i) => (depth >= 0 && depth <= STACK_DEPTH) || i === leaving,
    )
    .reverse();

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="relative min-h-0 flex-1">
        {shown.map(({ item: { member, tag, faded, tour }, depth }) => {
          const id = member.user_id;
          const gone = depth < 0;
          const isTop = depth === 0;
          const offset = isTop ? dx : 0;
          return (
            <article
              key={id}
              data-tour={tour}
              aria-label={memberName(member)}
              aria-hidden={!isTop}
              inert={!isTop}
              onTransitionEnd={() => gone && setLeavingId(null)}
              style={{
                zIndex: gone ? STACK_DEPTH + 2 : STACK_DEPTH + 1 - depth,
                transform: gone
                  ? "translateX(-130%) rotate(-14deg)"
                  : `translateX(${offset}px) rotate(${Math.max(-12, Math.min(offset / 20, 12))}deg) translateY(${depth * 10}px) scale(${1 - depth * 0.05})`,
                opacity: gone ? 0 : 1 - depth * 0.3,
              }}
              className={cn(
                "swipe-deck-card absolute inset-x-0 top-0 bottom-6 origin-bottom [container-type:size]",
                !(isTop && dx) &&
                  "transition-[transform,opacity] duration-300 ease-out",
              )}
            >
              <button
                type="button"
                aria-label={`See ${memberName(member)}'s card`}
                onClick={() => {
                  if (!dragged.current) setConnectingId(id);
                }}
                // Keyboard stand-in for the swipes.
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") next();
                  else if (e.key === "ArrowRight") setConnectingId(id);
                }}
                onPointerDown={(e) => {
                  start.current = { x: e.clientX, y: e.clientY };
                  dragged.current = false;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const s = start.current;
                  if (!s) return;
                  const mx = e.clientX - s.x;
                  if (Math.abs(mx) > Math.abs(e.clientY - s.y)) {
                    if (Math.abs(mx) > 8) dragged.current = true;
                    setDx(mx);
                  }
                }}
                onPointerUp={() => endDrag(true)}
                onPointerCancel={() => endDrag(false)}
                className="flex size-full touch-none items-center text-left focus-visible:outline-none"
              >
                <Polaroid member={member} tag={tag} faded={faded} fill />
              </button>
            </article>
          );
        })}
        {!top && footer && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center">
            {footer}
          </div>
        )}
      </div>

      <Sheet
        open={!!connecting}
        onOpenChange={(open) => !open && setConnectingId(null)}
      >
        <SheetContent
          side="bottom"
          onOpenAutoFocus={(e) => e.preventDefault()}
          {...swipe}
          // overscroll-none: no rubber-band at the top fighting the pull.
          className="max-h-[85svh] overflow-y-auto overscroll-none rounded-t-xl p-5 pb-8"
        >
          {connecting && (
            <>
              <SheetTitle className="text-xl font-light tracking-tight">
                {memberName(connecting)}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Connect with {memberName(connecting)}
              </SheetDescription>
              <div className="mt-2 flex flex-col gap-5">
                <MemberDetails
                  member={connecting}
                  isSelf={connecting.user_id === userId}
                />
                <MemberActions
                  key={connecting.user_id}
                  member={connecting}
                  isSelf={connecting.user_id === userId}
                  canModerate={
                    organizer &&
                    connecting.role !== "organizer" &&
                    connecting.user_id !== userId
                  }
                  connectBlock={connectBlock}
                  onDone={() => {
                    setConnectingId(null);
                    // Done with whoever's on top, so deal the next card.
                    if (connecting.user_id === top?.member.user_id) next();
                  }}
                />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
