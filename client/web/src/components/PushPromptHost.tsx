import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { loadVapidPublicKey } from "@/shared/push/subscription";
import { usePushPrompt } from "@/shared/push/usePushPrompt";
import { useUserStore } from "@/shared/stores";

export function PushPromptHost() {
  const { shouldPrompt, accept, dismiss } = usePushPrompt();
  const sponsor = useUserStore((s) => s.user?.role === "sponsor");
  const [enabling, setEnabling] = useState(false);

  // Wakes a scaled-to-zero server while the user reads the dialog.
  useEffect(() => {
    if (shouldPrompt) void loadVapidPublicKey();
  }, [shouldPrompt]);

  const handleOpenChange = (open: boolean) => {
    if (!open && !enabling) dismiss();
  };

  const handleEnable = async () => {
    setEnabling(true);
    try {
      await accept();
    } finally {
      setEnabling(false);
    }
  };

  return (
    // Held open while enabling: closing the OS permission sheet refocuses the
    // window, and the now-granted permission makes the step read as done.
    <Dialog open={shouldPrompt || enabling} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-w-xs flex-col rounded-xl p-5 sm:max-w-xs">
        <DialogHeader>
          <DialogTitle className="font-normal">Get Notified</DialogTitle>
          <DialogDescription>
            {sponsor
              ? "Allow push notifications so you hear when a hacker accepts your connect request or sends you one."
              : "Allow push notifications so we can let you know when reviews and announcements drop."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Button
            type="button"
            className="w-full rounded-full"
            loading={enabling}
            onClick={() => {
              void handleEnable();
            }}
          >
            Allow notifications
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full rounded-full"
            disabled={enabling}
            onClick={() => dismiss()}
          >
            Not now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
