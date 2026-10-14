import { type ReactNode, useRef, useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/shared/lib/utils";

import type { DirectoryMember } from "../types";
import { memberName } from "../utils";
import { MemberActions, MemberDetails } from "./MemberDialog";
import { Polaroid } from "./Polaroid";

export interface FeedItem {
  member: DirectoryMember;
  tag?: string;
  faded?: boolean;
  tour?: string;
}

interface ScrollFeedProps {
  items: FeedItem[];
  userId: string | undefined;
  organizer: boolean;
  connectBlock: "hidden" | "incomplete" | null;
  /** The last slide, e.g. paging. */
  footer?: ReactNode;
  className?: string;
}

// How far right (px) a card must be dragged to open the connect sheet.
const SWIPE_THRESHOLD = 80;

/**
 * The phone directory: one card per screen, snapped. Swiping up moves to the
 * next person; tapping or swiping right opens a sheet with the
 * rest of their card, the note and the connect button.
 */
export function ScrollFeed({
  items,
  userId,
  organizer,
  connectBlock,
  footer,
  className,
}: ScrollFeedProps) {
  const start = useRef<{ id: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number } | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  // Looked up on each render, so the sheet follows the store after connecting.
  const connecting =
    items.find((i) => i.member.user_id === connectingId)?.member ?? null;

  const endDrag = (open: boolean) => {
    if (open && drag && drag.dx > SWIPE_THRESHOLD) setConnectingId(drag.id);
    start.current = null;
    setDrag(null);
  };

  return (
    <>
      <div
        className={cn(
          "snap-y snap-mandatory overflow-y-auto overscroll-contain",
          className,
        )}
      >
        {items.map(({ member, tag, faded, tour }) => {
          const id = member.user_id;
          const dx = drag?.id === id ? drag.dx : 0;
          return (
            <article
              key={id}
              data-tour={tour}
              aria-label={memberName(member)}
              // Shorter than the feed, so the next person's card peeks in below.
              className="scroll-feed-card flex h-[calc(100%-4rem)] snap-start snap-always flex-col pb-3"
            >
              {/* Vertical drags stay with the browser (touch-pan-y); only
                  rightward ones move the card. */}
              <button
                type="button"
                aria-label={`See ${memberName(member)}'s card`}
                onClick={() => setConnectingId(id)}
                onPointerDown={(e) => {
                  start.current = { id, x: e.clientX, y: e.clientY };
                }}
                onPointerMove={(e) => {
                  const s = start.current;
                  if (!s || s.id !== id) return;
                  const mx = e.clientX - s.x;
                  if (mx > 0 && mx > Math.abs(e.clientY - s.y))
                    setDrag({ id, dx: mx });
                }}
                onPointerUp={() => endDrag(true)}
                onPointerCancel={() => endDrag(false)}
                style={
                  dx
                    ? {
                        transform: `translateX(${dx}px) rotate(${Math.min(dx / 40, 6)}deg)`,
                      }
                    : undefined
                }
                className={cn(
                  "min-h-0 flex-1 touch-pan-y text-left focus-visible:outline-none",
                  !dx && "transition-transform duration-200 ease-out",
                )}
              >
                <Polaroid
                  member={member}
                  tag={tag}
                  faded={faded}
                  fill
                  className="h-full"
                />
              </button>
            </article>
          );
        })}
        {footer && (
          <div className="flex h-full snap-start snap-always flex-col items-center justify-center gap-4 text-center">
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
          className="max-h-[85svh] overflow-y-auto rounded-t-xl p-5 pb-8"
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
                  onDone={() => setConnectingId(null)}
                />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
