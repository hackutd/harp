import { IconCheck, IconEdit } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { paletteColor } from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";
import type { ScheduleTag } from "@/types";

import { ScheduleTagMenu } from "./composer/ScheduleTagMenu";

/** The same rounded square the event card's tag picker shows. */
function TagSquare({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-4 shrink-0 rounded-[4px]"
      style={{ backgroundColor: color }}
    />
  );
}

export type ScheduleTagActions = {
  onCreate: (name: string, color: string) => Promise<ScheduleTag | null>;
  onUpdate: (
    tag: ScheduleTag,
    patch: { name?: string; color?: string },
  ) => Promise<ScheduleTag | null>;
  onDelete: (tag: ScheduleTag) => Promise<boolean>;
  /** How many events use a tag, to warn before recoloring it. */
  countEvents: (tagName: string) => number;
};

/** Clicking a tag toggles it in the filter; keys are lowercased tag names. */
export type ScheduleTagFilter = {
  selected: Set<string>;
  onToggle: (key: string) => void;
};

type ScheduleTagKeyProps = {
  scheduleTags: ScheduleTag[];
  /** Omitted for a read-only key. */
  actions?: ScheduleTagActions;
  filter?: ScheduleTagFilter;
};

type OpenMenu = {
  /** The tag whose color the menu's footer edits; empty until one is clicked. */
  name: string;
  top: number;
  left: number;
};

/**
 * The tag colour key. With actions, the edit icon beside "Tags" opens the
 * event card's dark tag menu just right of the sidebar, level with the heading.
 */
export function ScheduleTagKey({
  scheduleTags,
  actions,
  filter,
}: ScheduleTagKeyProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  if (!actions && scheduleTags.length === 0) return null;

  const toggleMenu = () => {
    const root = rootRef.current;
    if (menu || !root) {
      setMenu(null);
      return;
    }
    setMenu({
      // No tag is picked until one is clicked in the menu.
      name: "",
      top: root.getBoundingClientRect().top,
      // The sidebar's outer edge, past its border.
      left: root.closest("aside")?.getBoundingClientRect().right ?? 0,
    });
  };

  return (
    <div ref={rootRef} className="space-y-2 border-t p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Tags</p>
        {actions ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Add and edit tags"
                aria-expanded={menu !== null}
                // The menu's outside-click close leaves this to toggle it.
                data-side-menu-trigger
                className="text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground flex size-6 items-center justify-center rounded-md transition-colors"
                onClick={toggleMenu}
              >
                <IconEdit className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Add and edit tags</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <ul className="space-y-0.5">
        {scheduleTags.map((tag) => {
          const row = (
            <>
              <TagSquare color={paletteColor(tag.color).color} />
              <span className="min-w-0 flex-1 truncate">{tag.name}</span>
            </>
          );
          if (filter) {
            const key = tag.name.toLowerCase();
            const active = filter.selected.has(key);
            return (
              <li key={tag.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => filter.onToggle(key)}
                  className={cn(
                    "hover:bg-sidebar-accent flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm transition-colors",
                    active && "bg-sidebar-accent",
                  )}
                >
                  {row}
                  {active ? <IconCheck className="size-4 shrink-0" /> : null}
                </button>
              </li>
            );
          }
          return (
            <li
              key={tag.id}
              className={cn(
                "flex items-center gap-2 rounded-md px-1.5 py-1 text-sm",
                menu?.name === tag.name && "bg-sidebar-accent",
              )}
            >
              {row}
            </li>
          );
        })}
      </ul>

      {actions && menu
        ? // Portaled because the sidebar scrolls and would clip it. The menu
          // opens 15px past its anchor, so this sets it flush with the sidebar.
          createPortal(
            <div
              className="fixed z-50"
              style={{ top: menu.top, left: menu.left - 15 }}
            >
              <ScheduleTagMenu
                manage
                scheduleTags={scheduleTags}
                selectedName={menu.name}
                onSelect={(name) =>
                  setMenu((current) => current && { ...current, name })
                }
                onCreate={actions.onCreate}
                onUpdate={actions.onUpdate}
                onDelete={actions.onDelete}
                countOtherEvents={actions.countEvents}
                onClose={() => setMenu(null)}
              />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
