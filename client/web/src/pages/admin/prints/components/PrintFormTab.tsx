import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormSchemaTab } from "@/pages/admin/_shared";
import type { PrintBed } from "@/shared/lib/prints";

import { usePrintFormStore } from "../formStore";
import { usePrintsStore } from "../store";

const AXES = ["x", "y", "z"] as const;

/** Super admins only: the print form, whether it's open, and the bed size. */
export function PrintFormTab() {
  const requestsOpen = usePrintsStore((s) => s.requestsOpen);
  const bed = usePrintsStore((s) => s.bed);
  const { fetchJobs, setRequestsOpen, saveBed } = usePrintsStore.getState();
  const [draft, setDraft] = useState<Record<keyof PrintBed, string>>({
    x: "",
    y: "",
    z: "",
  });

  // Whether prints are open and the bed size ride along with the queue.
  useEffect(() => {
    const controller = new AbortController();
    void fetchJobs(controller.signal, true);
    return () => controller.abort();
  }, [fetchJobs]);
  useEffect(() => {
    setDraft({ x: String(bed.x), y: String(bed.y), z: String(bed.z) });
  }, [bed]);

  const next = { x: Number(draft.x), y: Number(draft.y), z: Number(draft.z) };
  const valid = AXES.every((a) => next[a] > 0 && next[a] <= 2000);
  const changed = AXES.some((a) => next[a] !== bed[a]);

  return (
    <FormSchemaTab
      store={usePrintFormStore}
      open={requestsOpen}
      onOpenChange={(open) => void setRequestsOpen(open)}
      openLabel="Accept 3D prints"
      openDescription="Checked-in hackers can only send prints while this is on. Separate from hardware requests, so prints can close before the hardware desk does."
      systemBlock="print_request"
      editorDescription="The questions a team answers when sending a print, shown to the desk when it reviews the file. The model, copies and team emails are always part of the form."
      saveTitle="Save the 3D print form?"
    >
      <Card className="shrink-0 py-0">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-medium">Bed size</p>
            <p className="text-sm text-muted-foreground">
              Your largest printer&apos;s build volume in mm. Hackers are
              warned, never stopped, when a model won&apos;t fit.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {AXES.map((axis, i) => (
              <span key={axis} className="flex items-center gap-2">
                {i > 0 && <span className="text-muted-foreground">×</span>}
                <Input
                  type="number"
                  min={1}
                  max={2000}
                  value={draft[axis]}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, [axis]: e.target.value }))
                  }
                  aria-label={`Bed ${axis.toUpperCase()} in mm`}
                  className="h-9 w-20"
                />
              </span>
            ))}
            <span className="text-sm text-muted-foreground">mm</span>
            <Button
              size="sm"
              disabled={!valid || !changed}
              onClick={() => void saveBed(next)}
            >
              Save
            </Button>
          </div>
        </CardContent>
      </Card>
    </FormSchemaTab>
  );
}
