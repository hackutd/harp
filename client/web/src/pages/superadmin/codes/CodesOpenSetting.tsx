import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { errorAlert } from "@/shared/lib/api";

import { fetchCodesEnabled, setCodesEnabled } from "./api";

/**
 * Opens sponsor codes to checked-in hackers. Until then their cards say codes
 * are available when hacking starts.
 */
export function CodesOpenSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCodesEnabled(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setEnabled(res.data.enabled);
      } else {
        errorAlert(res);
      }
    });
    return () => controller.abort();
  }, []);

  async function handleToggle(next: boolean) {
    setSaving(true);
    const res = await setCodesEnabled(next);
    if (res.status === 200 && res.data) {
      setEnabled(res.data.enabled);
      toast.success(
        res.data.enabled
          ? "Checked-in hackers can now get sponsor codes."
          : "Sponsor codes are closed. Hackers see them as available when hacking starts.",
      );
    } else {
      errorAlert(res);
    }
    setSaving(false);
  }

  return (
    <div className="flex shrink-0 items-center justify-between gap-4 rounded-lg border p-4">
      <div>
        <p className="text-sm font-light">Open codes to hackers</p>
        <p className="mt-1 text-xs font-light text-muted-foreground">
          Checked-in hackers see every card either way. While this is off, the
          cards say they&apos;re available when hacking starts and nobody can
          claim or request a code. Turn it on when hacking starts.
        </p>
      </div>
      <Switch
        checked={enabled ?? false}
        disabled={enabled === null || saving}
        onCheckedChange={(v) => void handleToggle(v)}
        aria-label="Open codes to hackers"
      />
    </div>
  );
}
