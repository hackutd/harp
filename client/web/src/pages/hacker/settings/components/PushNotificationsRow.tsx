import { IconBell } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { useInstallPrompt } from "@/shared/install";
import { toastPushResult } from "@/shared/push/subscription";
import { usePushSubscription } from "@/shared/push/usePushSubscription";

export function PushNotificationsRow() {
  const push = usePushSubscription();
  const install = useInstallPrompt();
  // The switch only disables while a toggle waits on the server, which can
  // take seconds on a cold start, so the subtitle says what is happening.
  const [turningOn, setTurningOn] = useState<boolean | null>(null);

  const handleToggle = async (checked: boolean) => {
    setTurningOn(checked);
    try {
      if (checked) {
        toastPushResult(await push.enable());
      } else {
        await push.disable();
        toast.success("Notifications disabled");
      }
    } finally {
      setTurningOn(null);
    }
  };

  return (
    <div className="flex min-h-15 items-center justify-between px-5 py-3.5">
      <div className="flex items-center gap-3">
        <IconBell className="size-4.5 text-ink" strokeWidth={1.5} />
        <div>
          <label
            htmlFor="settings-push-notifications"
            className="block text-sm font-normal text-ink"
          >
            Push notifications
          </label>
          <p className="text-xs font-light text-ink/65">
            {turningOn !== null
              ? turningOn
                ? "Turning on…"
                : "Turning off…"
              : push.supported
                ? "Decision & event alerts"
                : install.platform === "ios" && !install.installed
                  ? "Add to Home Screen to enable on iPhone"
                  : "Not supported in this browser"}
          </p>
        </div>
      </div>
      <Switch
        id="settings-push-notifications"
        checked={push.enabled}
        disabled={!push.supported || push.loading}
        onCheckedChange={handleToggle}
        className="data-[state=checked]:bg-tide"
      />
    </div>
  );
}
