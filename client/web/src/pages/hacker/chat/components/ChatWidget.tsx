import { IconMessageCircleFilled } from "@tabler/icons-react";
import { type Ref, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";

import { chatPlacement } from "../layout";
import {
  markPoyoArrived,
  POYO_LOOP_MS,
  POYO_WALK_MS,
  poyoHasArrived,
  prefersReducedMotion,
  preloadPoyo,
} from "../poyo";
import { useChatStore } from "../store";
import { usePoyoCycle } from "../usePoyoCycle";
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
            "chat-glass inset-0 flex max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 bg-surface/40 p-0 backdrop-blur-xl backdrop-saturate-[1.8] shadow-none data-[state=closed]:zoom-out-100! data-[state=open]:zoom-in-100! motion-reduce:animate-none sm:max-w-none md:inset-auto md:right-6 md:h-[560px] md:w-[380px] md:rounded-xl md:border md:border-ink/10 md:shadow-lg md:data-[state=open]:slide-in-from-bottom-2 theme-dark:shadow-none",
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
  const [arrival, setArrival] = useState<Arrival>(() =>
    prefersReducedMotion() || poyoHasArrived() ? "here" : "walking",
  );
  const [hovered, setHovered] = useState(false);
  const idle = usePoyoCycle(arrival === "here");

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
  const state = still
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
      onClick={onClick}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setHovered(true);
      }}
      onBlur={() => setHovered(false)}
      aria-label="Ask Poyo, the event assistant"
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
        className="pointer-events-none absolute top-1/2 right-full mr-1.5 -translate-y-1/2 rounded-full border border-ink/10 bg-surface px-2.5 py-1 text-xs font-light whitespace-nowrap text-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        Ask Poyo
      </span>
      {/* Grounds him in the corner on the light canvas. */}
      <span
        aria-hidden
        className="absolute inset-x-3 bottom-0.5 h-1.5 rounded-[50%] bg-black/15 blur-[3px]"
      />
      <span
        className={cn(
          "relative block transition-transform duration-200 group-active:scale-95 motion-reduce:transition-none",
          hovered && "-translate-y-0.5",
        )}
      >
        <PoyoFigure state={state} mirrored={state === "walk"} />
      </span>
      {/* The one constant hint that he opens a chat. */}
      <span
        aria-hidden
        className={cn(
          "absolute top-1 right-0 flex size-4.5 items-center justify-center rounded-full bg-tide text-white ring-2 ring-canvas transition-opacity duration-300",
          (arrival !== "here" || open) && "opacity-0",
        )}
      >
        <IconMessageCircleFilled className="size-2.5" />
      </span>
    </button>
  );
}
