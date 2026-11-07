import { IconMessageCircleFilled } from "@tabler/icons-react";
import { type Ref, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";

import { chatPlacement } from "../layout";
import {
  BUBBLE,
  markPoyoArrived,
  POYO_BUBBLE,
  POYO_LOOP_MS,
  POYO_NUDGE_EVERY_MS,
  POYO_NUDGE_FIRST_MS,
  POYO_NUDGE_SHOW_MS,
  POYO_NUDGES,
  POYO_WALK_MS,
  poyoHasArrived,
  prefersReducedMotion,
  preloadPoyo,
} from "../poyo";
import { useChatStore } from "../store";
import { usePoyoCycle } from "../usePoyoCycle";
import { formatResetTime } from "../utils";
import { ChatPanel } from "./ChatPanel";
import { PoyoFigure } from "./Poyo";

const PANEL_ID = "hacker-chat-panel";

/**
 * Floating assistant launcher for the hacker portal: Poyo, standing in the
 * bottom right corner, opens the chat as a popover card on desktop and a
 * full-screen sheet on phones. Renders nothing until the server confirms the
 * assistant is configured.
 */
export function ChatWidget() {
  const { pathname } = useLocation();
  const enabled = useChatStore((s) => s.enabled);
  const loadStatus = useChatStore((s) => s.loadStatus);
  const [open, setOpen] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  // Below md the chat covers the whole page, so it is a modal dialog there
  // (focus trap, inert page, scroll lock). The desktop popover stays open
  // beside the page while the hacker keeps using it.
  const isMobile = useIsMobile();
  const placement = chatPlacement(pathname);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  if (!enabled) return null;

  const close = () => setOpen(false);

  return (
    <div className={cn(placement.docked && "lg:hidden")}>
      <Dialog open={open} onOpenChange={setOpen} modal={isMobile}>
        <DialogContent
          id={PANEL_ID}
          aria-describedby={undefined}
          showCloseButton={false}
          // Phones land on the header so the keyboard stays down; desktop
          // leaves focus to ChatPanel, which puts it in the input.
          onOpenAutoFocus={(e) => {
            if (!isMobile) e.preventDefault();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            launcherRef.current?.focus();
          }}
          onInteractOutside={(e) => {
            if (!isMobile) e.preventDefault();
          }}
          overlayClassName="bg-transparent!"
          // Same layer as dialogs, so one opened from inside (or a toast)
          // still lands on top. Frosted glass over the page; the blur sits
          // here rather than on ChatPanel because a fading ancestor would cut
          // it off until the open animation ends. Like the portal's dialogs,
          // the card is flat in dark and keeps a soft shadow on the white
          // light canvas. No zoom, or the phone sheet grows out of the middle
          // of the screen.
          className={cn(
            "chat-glass inset-0 flex max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 bg-surface/70 p-0 backdrop-blur-xl backdrop-saturate-[1.8] shadow-none data-[state=closed]:zoom-out-100! data-[state=open]:zoom-in-100! motion-reduce:animate-none sm:max-w-none md:inset-auto md:right-6 md:h-[560px] md:w-[380px] md:rounded-xl md:border md:border-ink/10 md:shadow-lg md:data-[state=open]:slide-in-from-bottom-2 theme-dark:shadow-none",
            placement.popover,
            placement.docked && "lg:hidden",
          )}
        >
          <DialogTitle className="sr-only">Event assistant</DialogTitle>
          <ChatPanel variant="popover" onClose={close} />
        </DialogContent>
      </Dialog>

      {/* Placement is described in ../layout.ts. The right edge lines up
          with the tab bar capsule (inset-x-3). Below dialogs, sheets and the
          spotlight tour (z-50), level with the tab bar. He fades out while
          the chat is open, where Poyo appears inside it instead; the
          header's close button takes over. */}
      <div
        className={cn(
          "fixed right-3 z-40 transition-[opacity,visibility] duration-300 motion-reduce:transition-none md:right-6",
          placement.launcher,
          open && "invisible opacity-0",
        )}
      >
        <PoyoLauncher
          ref={launcherRef}
          open={open}
          onClick={() => setOpen((o) => !o)}
        />
      </div>
    </div>
  );
}

type Arrival = "walking" | "greeting" | "here";

/** The block's end while it is still ahead, re-rendering when it lifts. */
function useActiveBlock(): string | null {
  const blockedUntil = useChatStore((s) => s.blockedUntil);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wait = blockedUntil ? Date.parse(blockedUntil) - Date.now() : NaN;
    if (!(wait > 0)) return;
    const timer = setTimeout(() => setNow(Date.now()), wait + 50);
    return () => clearTimeout(timer);
  }, [blockedUntil]);
  return blockedUntil && Date.parse(blockedUntil) > now ? blockedUntil : null;
}

/**
 * One of Poyo's nudges every few minutes while `active`, each shown for a
 * few seconds. Going inactive hides it and restarts the wait.
 */
function useNudge(active: boolean): string | null {
  const [nudge, setNudge] = useState<string | null>(null);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(
      () =>
        setNudge(POYO_NUDGES[Math.floor(Math.random() * POYO_NUDGES.length)]),
      shown === 0 ? POYO_NUDGE_FIRST_MS : POYO_NUDGE_EVERY_MS,
    );
    return () => clearTimeout(timer);
  }, [active, shown]);

  useEffect(() => {
    if (!nudge) return;
    const timer = setTimeout(() => {
      setNudge(null);
      setShown((n) => n + 1);
    }, POYO_NUDGE_SHOW_MS);
    return () => clearTimeout(timer);
  }, [nudge]);

  return active ? nudge : null;
}

interface PoyoLauncherProps {
  ref: Ref<HTMLButtonElement>;
  open: boolean;
  onClick: () => void;
}

/**
 * Poyo as the chat button. He walks in from the right once per tab session,
 * waves, then idles. What says "click me" stays quiet: a small chat badge on
 * his shoulder, and on hover or keyboard focus he waves back, lifts a little
 * and names himself. He thinks while an answer is on its way.
 */
function PoyoLauncher({ ref, open, onClick }: PoyoLauncherProps) {
  const sending = useChatStore((s) => s.sending);
  const blocked = useActiveBlock();
  const [arrival, setArrival] = useState<Arrival>(() =>
    prefersReducedMotion() || poyoHasArrived() ? "here" : "walking",
  );
  const [hovered, setHovered] = useState(false);
  const [idle] = usePoyoCycle(arrival === "here");
  const nudge = useNudge(
    arrival === "here" && !open && !blocked && !hovered && !sending,
  );

  useEffect(() => {
    if (arrival === "here") {
      // Ready before the first hover, so his wave back never blinks.
      void preloadPoyo("wave");
      return;
    }
    markPoyoArrived();
    const timer = setTimeout(
      () => setArrival(arrival === "walking" ? "greeting" : "here"),
      arrival === "walking" ? POYO_WALK_MS : POYO_LOOP_MS.wave,
    );
    return () => clearTimeout(timer);
  }, [arrival]);

  const still = idle === "still";
  // Blocked, he stands in the corner sad and won't open the chat.
  const state =
    blocked && arrival !== "walking"
      ? "sad"
      : still
        ? "still"
        : arrival === "walking"
          ? "walk"
          : arrival === "greeting" || hovered
            ? "wave"
            : sending
              ? "thinking"
              : idle;

  return (
    <button
      ref={ref}
      type="button"
      onClick={blocked ? undefined : onClick}
      aria-disabled={blocked !== null || undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setHovered(true);
      }}
      onBlur={() => setHovered(false)}
      aria-label={
        blocked
          ? `Poyo isn't talking to you until ${formatResetTime(blocked)}`
          : "Ask Poyo, the event assistant"
      }
      aria-expanded={open}
      aria-controls={open ? PANEL_ID : undefined}
      className={cn(
        "group relative block w-14 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
        arrival === "walking" && "animate-poyo-walk-in",
      )}
    >
      {/* Names him on hover or keyboard focus only, so it never sits on
          top of the page. */}
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-full -mr-1 -translate-y-1/2 rounded-full border border-ink/10 bg-surface px-2.5 py-1 text-xs font-light whitespace-nowrap text-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {blocked
          ? `Not talking to you until ${formatResetTime(blocked)}`
          : "Ask Poyo"}
      </span>
      {/* A nudge in his chat bubble, its tail tip at his mouth just off
          the edge of his face. The wrapper does the positioning, since
          .chat-tail-* sets position: relative over Tailwind's absolute. */}
      {nudge && (
        <span
          aria-hidden
          className="pointer-events-none absolute right-full bottom-7.5 -mr-1.5 w-max max-w-60 animate-in fade-in-0 slide-in-from-right-1 duration-300 motion-reduce:animate-none"
        >
          <span
            className={cn(
              BUBBLE,
              POYO_BUBBLE,
              "chat-tail-right block rounded-br-none text-left",
            )}
          >
            {nudge}
          </span>
        </span>
      )}
      {/* Grounds him in the corner on the light canvas. */}
      <span
        aria-hidden
        className="absolute inset-x-3 bottom-0.5 h-1.5 rounded-[50%] bg-black/15 blur-[3px]"
      />
      <span
        className={cn(
          "relative block transition-transform duration-200 motion-reduce:transition-none",
          !blocked && "group-active:scale-95",
          hovered && !blocked && "-translate-y-0.5",
        )}
      >
        <PoyoFigure state={state} mirrored={state === "walk"} />
      </span>
      {/* The one constant hint that he opens a chat. */}
      <span
        aria-hidden
        className={cn(
          "absolute top-0 right-1 flex size-4.5 items-center justify-center rounded-full text-white transition-opacity duration-300",
          blocked ? "bg-destructive" : "bg-tide",
          (arrival !== "here" || open) && "opacity-0",
        )}
      >
        <IconMessageCircleFilled className="size-2.5" />
      </span>
    </button>
  );
}
