import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useState,
} from "react";

import { errorAlert } from "@/shared/lib/api";
import type { ScheduleTag } from "@/types";

import {
  createScheduleTag,
  deleteScheduleTag,
  fetchScheduleTags,
  updateScheduleTag,
} from "../api";
import type { ScheduleItem } from "../types";

/**
 * Loads the schedule tags and edits them. The server carries a rename or
 * delete onto every event (matching names ignoring case), so the same change
 * is mirrored onto the loaded events here instead of refetching them.
 */
export function useScheduleTags(
  setScheduleItems: Dispatch<SetStateAction<ScheduleItem[]>>,
) {
  const [scheduleTags, setScheduleTags] = useState<ScheduleTag[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetchScheduleTags(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) setScheduleTags(res.data.tags);
      else errorAlert(res);
    });
    return () => controller.abort();
  }, []);

  const createTag = useCallback(async (name: string, color: string) => {
    const res = await createScheduleTag({ name, color });
    if (res.status !== 201 || !res.data) {
      errorAlert(res);
      return null;
    }
    const created = res.data.tag;
    setScheduleTags((current) => [...current, created]);
    return created;
  }, []);

  const updateTag = useCallback(
    async (tag: ScheduleTag, patch: { name?: string; color?: string }) => {
      const res = await updateScheduleTag(tag.id, {
        name: patch.name ?? tag.name,
        color: patch.color ?? tag.color,
      });
      if (res.status !== 200 || !res.data) {
        errorAlert(res);
        return null;
      }
      const updated = res.data.tag;
      setScheduleTags((current) =>
        current.map((t) => (t.id === updated.id ? updated : t)),
      );
      if (updated.name !== tag.name) {
        const old = tag.name.toLowerCase();
        setScheduleItems((items) =>
          items.map((item) =>
            item.tags.some((n) => n.toLowerCase() === old)
              ? {
                  ...item,
                  tags: item.tags.map((n) =>
                    n.toLowerCase() === old ? updated.name : n,
                  ),
                }
              : item,
          ),
        );
      }
      return updated;
    },
    [setScheduleItems],
  );

  const deleteTag = useCallback(
    async (tag: ScheduleTag) => {
      const res = await deleteScheduleTag(tag.id);
      if (res.status !== 204) {
        errorAlert(res);
        return false;
      }
      setScheduleTags((current) => current.filter((t) => t.id !== tag.id));
      const name = tag.name.toLowerCase();
      setScheduleItems((items) =>
        items.map((item) =>
          item.tags.some((n) => n.toLowerCase() === name)
            ? {
                ...item,
                tags: item.tags.filter((n) => n.toLowerCase() !== name),
              }
            : item,
        ),
      );
      return true;
    },
    [setScheduleItems],
  );

  return { scheduleTags, createTag, updateTag, deleteTag };
}
