import { useMemo, useRef, useState } from "react";

import { formatMinuteTime } from "../../utils";
import { ScheduleSideMenu, ScheduleSideMenuItem } from "./ScheduleSideMenu";

type ScheduleTimeFieldProps = {
  label: string;
  value: number;
  /** Quarter-hour choices listed while nothing has been typed. */
  listOptions: number[];
  /** Turns typed text into the minutes it could mean; empty when invalid. */
  parse: (text: string) => number[];
  /** Optional muted hint beside each choice, e.g. the event's length. */
  describe?: (minute: number) => string;
  onCommit: (minute: number) => void;
};

// The menu renders into the nearest `relative` row of the card, so this field
// stays unpositioned.
export function ScheduleTimeField({
  label,
  value,
  listOptions,
  parse,
  describe,
  onCommit,
}: ScheduleTimeFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // null while not editing, so the field shows the committed value.
  const [draft, setDraft] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);

  const typed = draft !== null && draft !== formatMinuteTime(value);
  const options = useMemo(
    () =>
      typed
        ? parse(draft).sort((a, b) => Math.abs(a - value) - Math.abs(b - value))
        : listOptions,
    [draft, listOptions, parse, typed, value],
  );

  const commit = (minute: number | undefined) => {
    if (minute !== undefined) onCommit(minute);
    setDraft(null);
  };

  return (
    <>
      <input
        ref={inputRef}
        aria-label={label}
        aria-invalid={typed && draft.trim() !== "" && !options.length}
        data-escape-local
        className="hover:bg-muted focus:bg-muted aria-invalid:text-destructive w-[4.5rem] shrink-0 rounded-md px-1 py-0.5 text-[13px] tabular-nums outline-none disabled:pointer-events-none"
        value={draft ?? formatMinuteTime(value)}
        onFocus={(event) => {
          setDraft(event.target.value);
          setHighlight(
            Math.max(
              0,
              listOptions.findIndex((minute) => minute >= value),
            ),
          );
          event.target.select();
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setHighlight(0);
        }}
        // Only typed text commits on blur; browsing the list needs a pick.
        onBlur={() => commit(typed ? options[highlight] : undefined)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(options[highlight]);
            inputRef.current?.blur();
          } else if (event.key === "Escape") {
            // Undo the typing; the card skips Escape from [data-escape-local].
            setDraft(null);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setHighlight(
              (current) =>
                (current + step + options.length) % Math.max(options.length, 1),
            );
          }
        }}
      />
      {draft !== null && options.length ? (
        <ScheduleSideMenu label={`${label} options`} activeKey={highlight}>
          {options.map((minute, index) => (
            <ScheduleSideMenuItem
              key={minute}
              active={index === highlight}
              onHover={() => setHighlight(index)}
              onSelect={() => {
                commit(minute);
                inputRef.current?.blur();
              }}
            >
              {formatMinuteTime(minute)}
              {describe ? (
                <span className="text-white/50">{describe(minute)}</span>
              ) : null}
            </ScheduleSideMenuItem>
          ))}
        </ScheduleSideMenu>
      ) : null}
    </>
  );
}
