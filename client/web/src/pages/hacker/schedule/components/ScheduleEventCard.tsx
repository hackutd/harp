import { ScheduleComposerPanel } from "@/pages/admin/schedule/components/composer/ScheduleComposerPanel";
import type { ScheduleComposerSession } from "@/pages/admin/schedule/types";
import type { ScheduleTag } from "@/types";

const noop = () => {};

type ScheduleEventCardProps = {
  session: ScheduleComposerSession;
  scheduleDays: Date[];
  scheduleTags: ScheduleTag[];
  onClose: () => void;
  /** Hover preview handlers, for the desktop popover. */
  onPin?: () => void;
  onHoverEnter?: () => void;
  onHoverLeave?: () => void;
  /** Shows the card as a plain box (the phone sheet) instead of a popover. */
  sheetClassName?: string;
};

/**
 * The admin event card in read-only mode, used by both hacker layouts. Its
 * fields and menus are disabled, so the editing handlers never run.
 */
export function ScheduleEventCard({
  onPin = noop,
  onHoverEnter = noop,
  onHoverLeave = noop,
  ...props
}: ScheduleEventCardProps) {
  return (
    <ScheduleComposerPanel
      {...props}
      onPin={onPin}
      onHoverEnter={onHoverEnter}
      onHoverLeave={onHoverLeave}
      onCreateTag={async () => null}
      onUpdateTag={async () => null}
      onDeleteTag={async () => false}
      countOtherTagEvents={() => 0}
      creatingItem={false}
      deletingItem={false}
      onTimingChange={noop}
      onSave={async () => {}}
      onDelete={async () => {}}
    />
  );
}
