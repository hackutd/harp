import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";

import { errorAlert } from "@/shared/lib/api";
import { parseDateOnly, startOfDay } from "@/shared/lib/datetime";

import {
  fetchScheduleDateRange,
  fetchScheduleEditPermission,
  fetchScheduleItems,
} from "../api";
import { mapScheduleItemsToGrid } from "../mappers/mapScheduleItemsToGrid";
import type { ScheduleItem } from "../types";
import { getDateRange } from "../utils";

type UseScheduleDataResult = {
  loading: boolean;
  schedulingEnabled: boolean;
  canEdit: boolean;
  configuredStartDate: string | null;
  configuredEndDate: string | null;
  scheduleDays: Date[];
  scheduleItems: ScheduleItem[];
  setScheduleItems: Dispatch<SetStateAction<ScheduleItem[]>>;
  /** Fetches the date range and events again, e.g. after the dates change. */
  reload: () => void;
};

export function useScheduleData(): UseScheduleDataResult {
  const [loading, setLoading] = useState(true);
  const [rangeConfigured, setRangeConfigured] = useState(false);
  const [configuredStartDate, setConfiguredStartDate] = useState<string | null>(
    null,
  );
  const [configuredEndDate, setConfiguredEndDate] = useState<string | null>(
    null,
  );
  const [scheduleDays, setScheduleDays] = useState<Date[]>([]);
  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchScheduleData() {
      setLoading(true);

      const [rangeRes, scheduleRes, permRes] = await Promise.all([
        fetchScheduleDateRange(controller.signal),
        fetchScheduleItems(controller.signal),
        fetchScheduleEditPermission(controller.signal),
      ]);

      if (controller.signal.aborted) {
        return;
      }

      setCanEdit(permRes.status === 200 && !!permRes.data?.enabled);

      if (rangeRes.status === 200 && rangeRes.data) {
        const configured =
          rangeRes.data.configured &&
          !!rangeRes.data.start_date &&
          !!rangeRes.data.end_date;

        setRangeConfigured(configured);
        setConfiguredStartDate(rangeRes.data.start_date);
        setConfiguredEndDate(rangeRes.data.end_date);

        if (configured) {
          const start = parseDateOnly(rangeRes.data.start_date!);
          const end = parseDateOnly(rangeRes.data.end_date!);

          if (!start || !end || end < start) {
            setRangeConfigured(false);
            setScheduleDays([]);
            setScheduleItems([]);
            toast.error("Configured hackathon date range is invalid.");
          } else {
            const nextDays = getDateRange(startOfDay(start), startOfDay(end));
            setScheduleDays(nextDays);

            if (scheduleRes.status === 200 && scheduleRes.data) {
              setScheduleItems(
                mapScheduleItemsToGrid(scheduleRes.data.schedule, nextDays),
              );
            } else {
              setScheduleItems([]);
              errorAlert(scheduleRes);
            }
          }
        } else {
          setScheduleDays([]);
          setScheduleItems([]);
        }
      } else {
        setRangeConfigured(false);
        setConfiguredStartDate(null);
        setConfiguredEndDate(null);
        setScheduleDays([]);
        setScheduleItems([]);
        errorAlert(rangeRes);
      }

      setLoading(false);
    }

    fetchScheduleData();

    return () => {
      controller.abort();
    };
  }, [reloadKey]);

  const schedulingEnabled = useMemo(
    () => rangeConfigured && scheduleDays.length > 0,
    [rangeConfigured, scheduleDays.length],
  );

  return {
    loading,
    schedulingEnabled,
    canEdit,
    configuredStartDate,
    configuredEndDate,
    scheduleDays,
    scheduleItems,
    setScheduleItems,
    reload: useCallback(() => setReloadKey((key) => key + 1), []),
  };
}
