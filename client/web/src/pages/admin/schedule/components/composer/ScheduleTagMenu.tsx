import {
  IconCheck,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";

import { paletteColor, TAG_COLOR_KEYS } from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";
import type { ScheduleTag } from "@/types";

import { ScheduleSideMenu, ScheduleSideMenuItem } from "./ScheduleSideMenu";

export function Swatch({ color }: { color: string }) {
  return (
    <span
      className="size-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: color }}
    />
  );
}

/** The tag's color square, with a white check on it when it's the event's
 * tag. "No tag" has no color, so it gets an outline instead. */
function TagBox({ color, checked }: { color?: string; checked: boolean }) {
  return (
    <span
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px]",
        !color && "border border-white/30",
      )}
      style={color ? { backgroundColor: color } : undefined}
    >
      {checked ? (
        <IconCheck className="size-3 text-white" strokeWidth={3} />
      ) : null}
    </span>
  );
}

const ROW = "gap-2.5 py-2 text-sm";

/** Cancel / Save changes (or another save label), with an optional line about what else it changes. */
function ConfirmChange({
  message,
  onCancel,
  onSave,
  saveLabel = "Save changes",
  className,
}: {
  message?: ReactNode;
  onCancel: () => void;
  onSave: () => void;
  saveLabel?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      {message ? (
        <p className="mb-2 text-xs leading-relaxed text-white/70">{message}</p>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          className="rounded-md px-2 py-1 text-xs text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded-md bg-white px-2 py-1 text-xs font-medium text-black transition-colors hover:bg-white/90"
          onClick={onSave}
        >
          {saveLabel}
        </button>
      </div>
    </div>
  );
}

function otherEvents(count: number) {
  return `${count} other event${count === 1 ? "" : "s"}`;
}

// Pulled left by its own padding so typed text lines up with the row's name.
const MENU_INPUT =
  "-ml-1.5 min-w-0 flex-1 rounded-md bg-white/10 px-1.5 py-1 text-sm text-white outline-none placeholder:text-white/40";

type ScheduleTagMenuProps = {
  scheduleTags: ScheduleTag[];
  /** The event's tag name; empty for none. */
  selectedName: string;
  /** Sets the event's tag. Picking a row also closes the menu; creating,
   * renaming or deleting keeps it open so the color can be set next. */
  onSelect: (name: string) => void;
  onCreate: (name: string, color: string) => Promise<ScheduleTag | null>;
  onUpdate: (
    tag: ScheduleTag,
    patch: { name?: string; color?: string },
  ) => Promise<ScheduleTag | null>;
  onDelete: (tag: ScheduleTag) => Promise<boolean>;
  /** How many other events use a tag, to warn before recoloring them all. */
  countOtherEvents: (tagName: string) => number;
  onClose: () => void;
  /**
   * Managing tags from the sidebar rather than picking the event's: no "No
   * tag" row, picking a tag only moves the color footer to it, and the menu
   * opens to the right.
   */
  manage?: boolean;
};

/**
 * Notion-style tag picker: pick a tag, rename or delete one from its pencil,
 * add one at the bottom, and recolor the event's tag from the swatches.
 */
export function ScheduleTagMenu({
  scheduleTags,
  selectedName,
  onSelect,
  onCreate,
  onUpdate,
  onDelete,
  countOtherEvents,
  onClose,
  manage = false,
}: ScheduleTagMenuProps) {
  const [editingID, setEditingID] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // The new tag's typed name; Add tag (or Enter) creates it.
  const [newTagName, setNewTagName] = useState("");
  // A picked color waiting on Save changes, since it repaints every event.
  const [pendingColor, setPendingColor] = useState<string | null>(null);
  // A typed name waiting on Save changes, since it renames it on every event.
  const [pendingRename, setPendingRename] = useState<{
    tag: ScheduleTag;
    name: string;
  } | null>(null);
  // A tag waiting on Delete tag, since it drops the tag from every event.
  const [pendingDelete, setPendingDelete] = useState<ScheduleTag | null>(null);
  // Escape closes the whole menu; the input's blur on the way out must not save.
  const discardRef = useRef(false);

  const selected = scheduleTags.find(
    (tag) => tag.name.toLowerCase() === selectedName.toLowerCase(),
  );
  // New tags take the first palette color nobody uses yet.
  const nextColor =
    TAG_COLOR_KEYS.find((key) => !scheduleTags.some((t) => t.color === key)) ??
    "gray";

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      discardRef.current = true;
      setPendingRename(null);
    }
  };

  // Typing stages the name as it changes, so the confirm shows at once; only
  // Save changes applies it.
  const stageRename = (tag: ScheduleTag, text: string) => {
    const name = text.trim();
    setPendingRename(!name || name === tag.name ? null : { tag, name });
  };

  const rename = (tag: ScheduleTag, text: string) => {
    setEditingID(null);
    if (discardRef.current) setPendingRename(null);
    else stageRename(tag, text);
  };

  const saveRename = async () => {
    if (!pendingRename) return;
    const { tag, name } = pendingRename;
    setPendingRename(null);
    const updated = await onUpdate(tag, { name });
    if (updated && selected?.id === tag.id) onSelect(updated.name);
  };

  const cancelCreate = () => {
    setCreating(false);
    setNewTagName("");
  };

  const create = async () => {
    const name = newTagName.trim();
    if (!name) return;
    cancelCreate();
    const created = await onCreate(name, nextColor);
    if (created) onSelect(created.name);
  };

  // Closes the name field and asks first; a typed rename is dropped since the
  // tag is going away.
  const stageDelete = (tag: ScheduleTag) => {
    discardRef.current = true;
    setEditingID(null);
    setPendingRename(null);
    setPendingDelete(tag);
  };

  const remove = async () => {
    if (!pendingDelete) return;
    const tag = pendingDelete;
    setPendingDelete(null);
    if ((await onDelete(tag)) && selected?.id === tag.id) onSelect("");
  };

  return (
    <ScheduleSideMenu
      label="Tag"
      // Narrow, with the colors in two evenly spaced rows of six.
      widthClassName="w-52"
      side={manage ? "right" : "left"}
      footer={
        <>
          {selected ? (
            <div className="border-t border-white/10 px-3.5 pt-2 pb-3">
              <p className="pb-2 text-xs text-white/50">Tag color</p>
              <div className="mx-auto grid w-fit grid-cols-6 gap-2.5">
                {TAG_COLOR_KEYS.map((key) => {
                  const color = paletteColor(key);
                  const isCurrent = selected.color === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={color.label}
                      aria-pressed={isCurrent}
                      title={color.label}
                      className={cn(
                        "flex size-4 items-center justify-center rounded-[4px] transition-transform hover:scale-110",
                        pendingColor === key &&
                          "ring-2 ring-white ring-offset-1 ring-offset-[#252525]",
                      )}
                      style={{ backgroundColor: color.color }}
                      // Picking only stages the color; Save changes applies it.
                      onClick={() => setPendingColor(isCurrent ? null : key)}
                    >
                      {isCurrent ? (
                        <IconCheck
                          className="size-3 text-white"
                          strokeWidth={3}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {pendingColor ? (
                <ConfirmChange
                  className="mt-3"
                  message={
                    countOtherEvents(selected.name) > 0
                      ? `Also recolors ${otherEvents(countOtherEvents(selected.name))}.`
                      : null
                  }
                  onCancel={() => setPendingColor(null)}
                  onSave={() => {
                    setPendingColor(null);
                    void onUpdate(selected, { color: pendingColor });
                  }}
                />
              ) : null}
            </div>
          ) : manage ? (
            <p className="border-t border-white/10 px-3.5 py-3 text-xs text-white/50">
              Pick a tag to change its color.
            </p>
          ) : null}
          {/* Below the card, like the color change. */}
          {/* Shows once a new tag's name is typed, below the card. */}
          {creating && newTagName.trim() ? (
            <ConfirmChange
              className="border-t border-white/10 px-3.5 py-3"
              saveLabel="Add tag"
              onCancel={cancelCreate}
              onSave={() => void create()}
            />
          ) : null}
          {pendingRename ? (
            <ConfirmChange
              className="border-t border-white/10 px-3.5 py-3"
              message={
                countOtherEvents(pendingRename.tag.name) > 0
                  ? `Are you sure? This renames ${otherEvents(countOtherEvents(pendingRename.tag.name))}.`
                  : "Are you sure?"
              }
              onCancel={() => setPendingRename(null)}
              onSave={() => void saveRename()}
            />
          ) : null}
          {pendingDelete ? (
            <ConfirmChange
              className="border-t border-white/10 px-3.5 py-3"
              saveLabel="Delete tag"
              message={
                countOtherEvents(pendingDelete.name) > 0
                  ? `Are you sure? Removes it from ${otherEvents(countOtherEvents(pendingDelete.name))}.`
                  : "Are you sure?"
              }
              onCancel={() => setPendingDelete(null)}
              onSave={() => void remove()}
            />
          ) : null}
        </>
      }
      activeKey={selected?.id ?? null}
      onClose={onClose}
    >
      {manage ? null : (
        <ScheduleSideMenuItem
          active={!selectedName}
          className={ROW}
          onSelect={() => {
            onSelect("");
            onClose();
          }}
        >
          <TagBox checked={!selectedName} />
          <span className="text-white/50">No tag</span>
        </ScheduleSideMenuItem>
      )}

      {scheduleTags.map((tag) => (
        <Fragment key={tag.id}>
          {editingID === tag.id ? (
            <div className="flex items-center gap-2.5 py-1 pr-1 pl-2.5">
              <TagBox
                color={paletteColor(tag.color).color}
                // Managing tags assigns none, so nothing is ticked.
                checked={!manage && selected?.id === tag.id}
              />
              <input
                autoFocus
                aria-label="Tag name"
                defaultValue={tag.name}
                maxLength={50}
                className={MENU_INPUT}
                onKeyDown={handleInputKeyDown}
                onChange={(event) =>
                  stageRename(tag, event.currentTarget.value)
                }
                onBlur={(event) => rename(tag, event.currentTarget.value)}
              />
              <button
                type="button"
                aria-label={`Delete ${tag.name}`}
                className="flex size-6 shrink-0 items-center justify-center text-white/50 transition-colors hover:text-red-400"
                // Keep the input focused so its blur doesn't save first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => stageDelete(tag)}
              >
                <IconTrash className="size-3.5" />
              </button>
            </div>
          ) : (
            <div className="group relative">
              <ScheduleSideMenuItem
                active={selected?.id === tag.id}
                className={ROW}
                onSelect={() => {
                  // A staged color belongs to the tag it was picked for.
                  setPendingColor(null);
                  onSelect(tag.name);
                  if (!manage) onClose();
                }}
              >
                <TagBox
                  color={paletteColor(tag.color).color}
                  // Managing tags assigns none, so nothing is ticked.
                  checked={!manage && selected?.id === tag.id}
                />
                <span className="truncate pr-5">{tag.name}</span>
              </ScheduleSideMenuItem>
              <button
                type="button"
                aria-label={`Edit ${tag.name}`}
                className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-white/50 opacity-0 transition-opacity group-hover:opacity-100 hover:text-white focus-visible:opacity-100"
                onClick={() => {
                  discardRef.current = false;
                  setPendingRename(null);
                  setPendingDelete(null);
                  setEditingID(tag.id);
                }}
              >
                <IconPencil className="size-3.5" />
              </button>
            </div>
          )}
        </Fragment>
      ))}

      {creating ? (
        <div className="flex items-center gap-2.5 py-1 pr-1 pl-2.5">
          <TagBox color={paletteColor(nextColor).color} checked={false} />
          <input
            autoFocus
            aria-label="New tag name"
            placeholder="Tag name"
            maxLength={50}
            className={MENU_INPUT}
            value={newTagName}
            onChange={(event) => setNewTagName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void create();
              } else if (event.key === "Escape") {
                cancelCreate();
              }
            }}
            // Leaving it empty closes it; a typed name waits on Add tag.
            onBlur={() => {
              if (!newTagName.trim()) cancelCreate();
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-white/60 transition-colors hover:bg-white/10 hover:text-white"
          onClick={() => setCreating(true)}
        >
          <span className="flex w-4 shrink-0 justify-center">
            <IconPlus className="size-4" />
          </span>
          New tag
        </button>
      )}
    </ScheduleSideMenu>
  );
}
