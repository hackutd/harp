import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleMinus,
  IconCirclePlus,
  IconCircleX,
  IconScan,
  IconUser,
  type TablerIcon,
} from "@tabler/icons-react";
import { useCallback } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useQrScanner } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import type { ScanTone } from "@/shared/scans/types";
import { spendsPoints } from "@/shared/scans/utils";
import { usePointsConfigStore } from "@/shared/stores";

import { useScansStore } from "../store";

// Failures say which kind they are: a repeat, a refusal about the person, or
// trouble with the scanner's own connection or account.
const TONES: Record<ScanTone, { Icon: TablerIcon; className: string }> = {
  success: {
    Icon: IconCircleCheck,
    className: "bg-green-100/95 text-green-800",
  },
  already: {
    Icon: IconAlertTriangle,
    className: "bg-amber-100/95 text-amber-800",
  },
  refused: { Icon: IconCircleX, className: "bg-red-100/95 text-red-800" },
  trouble: { Icon: IconAlertCircle, className: "bg-muted/95 text-foreground" },
};

export function ScannerDialog() {
  const {
    activeScanType,
    lastScanResult,
    scanning,
    setActiveScanType,
    performScan,
    clearLastResult,
  } = useScansStore();
  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const spends = !!activeScanType && spendsPoints(activeScanType.category);
  // Shown big so staff can check the code against the face in front of them.
  const person = lastScanResult?.success
    ? lastScanResult.scan?.person
    : undefined;

  const tone = lastScanResult && TONES[lastScanResult.tone];

  const { videoRef, error, mirrored } = useQrScanner({
    enabled: !!activeScanType,
    paused: !!lastScanResult || scanning,
    onDetect: (text) => void performScan(text),
  });

  const handleResume = useCallback(() => {
    clearLastResult();
  }, [clearLastResult]);

  const handleClose = useCallback(() => {
    setActiveScanType(null);
  }, [setActiveScanType]);

  return (
    <Dialog
      open={!!activeScanType}
      onOpenChange={(open) => !open && handleClose()}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Scanning: {activeScanType?.display_name}</DialogTitle>
          <DialogDescription>
            Point camera at a hacker&apos;s QR code to scan
          </DialogDescription>
        </DialogHeader>

        {activeScanType && activeScanType.points > 0 && (
          <div
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
              spends
                ? "bg-rose-50 text-rose-800"
                : "bg-emerald-50 text-emerald-800"
            }`}
          >
            {spends ? (
              <IconCircleMinus className="size-5 shrink-0" />
            ) : (
              <IconCirclePlus className="size-5 shrink-0" />
            )}
            <p>
              Each scan{" "}
              <span className="font-semibold">
                {spends ? "deducts" : "adds"} {activeScanType.points}{" "}
                {pointsName}
              </span>{" "}
              {spends
                ? "from the hacker's balance. Scans fail if they can't afford it."
                : "to the hacker's balance."}
            </p>
          </div>
        )}

        <div className="relative">
          {error ? (
            <div className="flex aspect-square items-center justify-center rounded-lg bg-muted p-6 text-center text-sm text-muted-foreground">
              <div className="space-y-2">
                <IconAlertCircle className="mx-auto size-8" />
                <p>{error}</p>
              </div>
            </div>
          ) : (
            <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-black">
              <video
                ref={videoRef}
                className={cn(
                  "h-full w-full object-cover",
                  mirrored && "-scale-x-100",
                )}
                playsInline
                muted
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className="rounded-lg border-2 border-white/80"
                  style={{
                    width: 250,
                    height: 250,
                    boxShadow: "0 0 0 9999px rgba(0,0,0,0.5)",
                  }}
                />
              </div>
            </div>
          )}

          {lastScanResult && tone && (
            <div
              className={cn(
                "absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-lg px-4 text-center",
                tone.className,
              )}
            >
              {person ? (
                <>
                  <Avatar className="size-20 rounded-full ring-4 ring-green-600">
                    <AvatarImage
                      src={person.photo_url}
                      alt=""
                      className="object-cover"
                    />
                    <AvatarFallback className="rounded-full bg-white/70">
                      <IconUser aria-hidden className="size-9" />
                    </AvatarFallback>
                  </Avatar>
                  <p className="max-w-full px-4 text-center text-xl font-semibold break-words">
                    {person.name}
                  </p>
                  {person.under_18 && (
                    <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-200 px-3 py-1 text-sm font-medium text-amber-900">
                      <IconAlertTriangle aria-hidden className="size-4" />
                      Under 18 (on application)
                    </p>
                  )}
                </>
              ) : (
                <tone.Icon className="size-12" />
              )}
              <p className="text-lg font-medium">{lastScanResult.message}</p>
              {lastScanResult.success &&
                (lastScanResult.scan?.points ?? 0) !== 0 && (
                  <p className="text-sm font-medium">
                    {(lastScanResult.scan?.points ?? 0) > 0
                      ? `+${lastScanResult.scan?.points}`
                      : `−${Math.abs(lastScanResult.scan?.points ?? 0)}`}{" "}
                    {pointsName}
                  </p>
                )}
              {lastScanResult.success &&
                lastScanResult.scan?.balance !== undefined && (
                  <p className="text-sm font-light">
                    Remaining balance: {lastScanResult.scan.balance}{" "}
                    {pointsName}
                  </p>
                )}
              {lastScanResult.success && lastScanResult.scan?.meal_group && (
                <p className="text-sm font-medium">
                  Meal group: {lastScanResult.scan.meal_group}
                </p>
              )}
              <Button variant="outline" onClick={handleResume}>
                <IconScan className="mr-2 size-4" />
                Scan Next
              </Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Stop Scanning
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
