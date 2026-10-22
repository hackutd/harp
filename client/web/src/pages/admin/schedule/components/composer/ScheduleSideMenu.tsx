import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "@/shared/lib/utils";

type ScheduleSideMenuProps = {
  label: string;
  /** Changes whenever the active row moves, so it is kept in view. */
  activeKey: string | number | null;
  /** Outside clicks close the menu; clicks on a [data-side-menu-trigger] don't. */
  onClose?: () => void;
  /** Tailwind width class; the time and day lists stay narrow. */
  widthClassName?: string;
  /** Pinned under the list (which alone scrolls), so it's always visible and
   * growing it extends the menu downward. */
  footer?: ReactNode;
  /** The side it opens on; it still flips right when there's no room. */
  side?: "left" | "right";
  children: ReactNode;
};

/**
 * Notion-style dark menu that opens beside the event card instead of over it.
 * Render it inside a full-width, `relative` row of the card: it sits just past
 * the card's 14px padding and 1px border, flush on its left (or the right when there's no room).
 */
export function ScheduleSideMenu({
  label,
  activeKey,
  onClose,
  widthClassName = "w-44",
  footer,
  side = "left",
  children,
}: ScheduleSideMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState({ side, shiftY: 0 });

  // Re-measured as the menu grows (e.g. the tag menu's confirm step), so a
  // taller menu moves up instead of running off the bottom of the screen.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const update = () => {
      const rect = menu.getBoundingClientRect();
      setPlacement((current) => {
        const next = {
          side:
            current.side === "left" && rect.left < 8 ? "right" : current.side,
          shiftY: Math.min(
            0,
            window.innerHeight - 8 - (rect.bottom - current.shiftY),
          ),
        };
        return next.side === current.side && next.shiftY === current.shiftY
          ? current
          : next;
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(menu);
    return () => observer.disconnect();
  }, []);

  // Keep the active row in view without scrolling anything outside the menu.
  useLayoutEffect(() => {
    const menu = listRef.current;
    const active = menu?.querySelector<HTMLElement>("[data-active]");
    if (!menu || !active) return;
    if (
      active.offsetTop < menu.scrollTop ||
      active.offsetTop + active.offsetHeight >
        menu.scrollTop + menu.clientHeight
    ) {
      menu.scrollTop =
        active.offsetTop - menu.clientHeight / 2 + active.offsetHeight / 2;
    }
  }, [activeKey]);

  useEffect(() => {
    if (!onClose) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (menuRef.current?.contains(target)) return;
      if (target.closest("[data-side-menu-trigger]")) return;
      onClose();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      data-escape-local
      className={cn(
        "absolute top-0 z-50 flex flex-col overflow-hidden rounded-xl bg-[#252525] text-[13px] text-white/90 shadow-2xl",
        widthClassName,
        placement.side === "left"
          ? "right-[calc(100%+15px)]"
          : "left-[calc(100%+15px)]",
      )}
      style={{ transform: `translateY(${placement.shiftY}px)` }}
    >
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        className="relative max-h-72 min-h-0 overflow-y-auto p-1"
      >
        {children}
      </div>
      {footer}
    </div>
  );
}

type ScheduleSideMenuItemProps = {
  active: boolean;
  onSelect: () => void;
  onHover?: () => void;
  className?: string;
  children: ReactNode;
};

export function ScheduleSideMenuItem({
  active,
  onSelect,
  onHover,
  className,
  children,
}: ScheduleSideMenuItemProps) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      data-active={active || undefined}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left tabular-nums hover:bg-white/10",
        active && "bg-white/10",
        className,
      )}
      // Keep focus where it is (a time input commits on blur).
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHover}
      onClick={onSelect}
    >
      {children}
    </button>
  );
}
