import { useLocation } from "react-router";

import { useChatStore } from "./store";

export interface ChatPlacement {
  /** Bottom offset of the floating launcher. */
  launcher: string;
  /**
   * Bottom offset and height cap of the desktop popover. It sits where the
   * launcher stands, since the launcher fades out while the chat is open.
   */
  popover: string;
  /**
   * SidebarInset bottom padding that lets the page's last lines scroll clear
   * of the launcher, or null where the layout keeps its own padding.
   */
  pagePadding: string | null;
  /** The page docks the chat beside itself from lg up instead. */
  docked: boolean;
}

/*
 * Phones: the tab bar floats max(1.25rem, 0.5rem + safe area) off the bottom
 * (MobileTabBar) and is 4rem tall, so the launcher (3.5rem) sits 0.75rem above
 * it, like the directory's sticky save button. Desktop: the corner.
 *
 * Toasts share that corner (sonner's default bottom-right, lifted to 6.5rem on
 * phones in components/ui/sonner.tsx) and sit above it for their few seconds.
 * That overlap is accepted rather than moving every toast in the portal.
 */
const DEFAULT: ChatPlacement = {
  launcher:
    "bottom-[calc(max(1.25rem,calc(0.5rem+env(safe-area-inset-bottom)))+4.75rem)] md:bottom-6",
  popover: "md:bottom-6 md:max-h-[calc(100svh-3rem)]",
  pagePadding:
    "pb-[calc(max(1.25rem,calc(0.5rem+env(safe-area-inset-bottom)))+9rem)] md:pb-0",
  docked: false,
};

export function chatPlacement(pathname: string): ChatPlacement {
  // The application wizard swaps the tab bar for its own fixed step bar
  // (every breakpoint, 4rem plus the safe area), so the launcher clears that
  // instead. The wizard already pads 8rem; 1rem more clears the launcher, and
  // that strip stays under the step bar.
  if (pathname.startsWith("/app/apply")) {
    return {
      launcher: "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]",
      popover:
        "md:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:max-h-[calc(100svh-6.25rem-env(safe-area-inset-bottom))]",
      pagePadding: "pb-[calc(1rem+env(safe-area-inset-bottom))]",
      docked: false,
    };
  }
  // The directory card editor keeps a full-width save button stuck just
  // above the tab bar on phones, so the launcher rides above it there. More
  // padding would only lift that button back under the launcher.
  if (pathname === "/app/directory/me") {
    return {
      ...DEFAULT,
      launcher:
        "bottom-[calc(max(1.25rem,calc(0.5rem+env(safe-area-inset-bottom)))+8.5rem)] md:bottom-6",
      pagePadding: null,
    };
  }
  // These pages fill exactly the screen above the tab bar on phones (the
  // hackerpack embed, the directory's card stack), so they keep the layout's
  // padding. The hackerpack docks the chat beside the page from lg up.
  if (pathname.startsWith("/app/notion/")) {
    return { ...DEFAULT, pagePadding: null, docked: true };
  }
  if (/^\/app\/directory\/?$/.test(pathname)) {
    return { ...DEFAULT, pagePadding: null };
  }
  return DEFAULT;
}

/** True once the server confirms this deployment has an assistant. */
export function useChatEnabled(): boolean {
  return useChatStore((s) => s.enabled === true);
}

/** The current page's launcher clearance (see ChatPlacement.pagePadding). */
export function useChatPagePadding(): string | null {
  const { pathname } = useLocation();
  const enabled = useChatEnabled();
  return enabled ? chatPlacement(pathname).pagePadding : null;
}
