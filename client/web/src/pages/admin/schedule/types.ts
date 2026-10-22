export type ScheduleItem = {
  id: string;
  dayIndex: number;
  /** Minutes past the start day's local midnight; an overnight end exceeds 1440. */
  startMinute: number;
  endMinute: number;
  title: string;
  location: string;
  details: string;
  tags: string[];
};

/** The part of an event drawn in one day column, in that day's minutes. */
export type ScheduleDaySegment = {
  item: ScheduleItem;
  dayIndex: number;
  startMinute: number;
  endMinute: number;
};

export type ScheduleComposerValues = {
  title: string;
  location: string;
  details: string;
  tag: string;
};

export type ScheduleComposerMode = "create" | "edit";

export type ScheduleComposerTiming = {
  dayIndex: number;
  startMinute: number;
  endMinute: number;
};

export type ScheduleComposerSession = ScheduleComposerTiming & {
  sessionID: number;
  mode: ScheduleComposerMode;
  itemID: string | null;
  initialValues: ScheduleComposerValues;
  /** Admin schedule editing is disabled: show the item without save/delete. */
  readOnly: boolean;
  /**
   * False while the card is only a hover preview; clicking the bar or into the
   * card pins it open for editing.
   */
  pinned: boolean;
};
