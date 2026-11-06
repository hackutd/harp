import {
  IconAlertCircle,
  IconAlertTriangle,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconCircleX,
  IconConfetti,
  IconDoorEnter,
  IconDots,
  IconFlag,
  IconFolder,
  IconGift,
  IconPresentation,
  IconScan,
  IconShoppingCart,
  IconToolsKitchen2,
  IconUser,
  IconUserCheck,
  type TablerIcon,
} from "@tabler/icons-react";
import { useEffect } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useQrScanner } from "@/shared/hooks";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import { cn } from "@/shared/lib/utils";
import type {
  ScanTone,
  ScanType,
  ScanTypeCategory,
} from "@/shared/scans/types";
import { formatPointsDelta, spendsPoints } from "@/shared/scans/utils";
import { usePointsConfigStore } from "@/shared/stores";

import { useScannerStore } from "../store";

const CATEGORY_ICONS: Record<ScanTypeCategory, TablerIcon> = {
  check_in: IconUserCheck,
  meal: IconToolsKitchen2,
  swag: IconGift,
  other: IconDots,
  walk_in: IconDoorEnter,
  shop: IconShoppingCart,
  ctf: IconFlag,
  workshop: IconPresentation,
  fun: IconConfetti,
};

const CATEGORY_LABELS: Record<ScanTypeCategory, string> = {
  check_in: "Check-in",
  meal: "Meals",
  swag: "Swag",
  other: "Other",
  walk_in: "Walk-in",
  shop: "Shop",
  ctf: "CTF",
  workshop: "Workshops",
  fun: "Fun events",
};

// Failures say which kind they are: a repeat, a refusal about the person, or
// trouble with the scanner's own connection or account.
const TONE_ICONS: Record<ScanTone, { Icon: TablerIcon; className: string }> = {
  success: { Icon: IconCircleCheck, className: "text-emerald-400" },
  already: { Icon: IconAlertTriangle, className: "text-amber-400" },
  refused: { Icon: IconCircleX, className: "text-red-400" },
  trouble: { Icon: IconAlertCircle, className: "text-ink/65" },
};

/** Signed points badge: green adds to a hacker's balance, red spends it. */
function PointsPill({
  scanType,
  pointsName,
}: {
  scanType: ScanType;
  pointsName?: string;
}) {
  const spends = spendsPoints(scanType.category);
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums",
        spends ? BADGE_COLORS.red : BADGE_COLORS.green,
      )}
    >
      {formatPointsDelta(scanType)}
      {pointsName && ` ${pointsName}`}
    </span>
  );
}

export function ScannerView() {
  const {
    scanTypes,
    stats,
    loading,
    scanning,
    activeScanType,
    lastScanResult,
    fetchScannerData,
    performScan,
    setActiveScanType,
    clearLastResult,
  } = useScannerStore();
  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const pointsEnabled = usePointsConfigStore((s) => s.pointsEnabled);
  const fetchPointsConfig = usePointsConfigStore((s) => s.fetchPointsConfig);

  useEffect(() => {
    const controller = new AbortController();
    fetchScannerData(controller.signal);
    fetchPointsConfig(controller.signal);
    return () => {
      controller.abort();
      // Stop the camera and drop any stale result when leaving the tab
      setActiveScanType(null);
    };
  }, [fetchScannerData, fetchPointsConfig, setActiveScanType]);

  const { videoRef, error, mirrored } = useQrScanner({
    enabled: !!activeScanType,
    paused: !!lastScanResult || scanning,
    onDetect: (text) => void performScan(text),
  });

  const activeTypes = scanTypes.filter((st) => st.is_active);
  const groupedTypes = new Map<ScanTypeCategory, ScanType[]>();
  for (const scanType of activeTypes) {
    const group = groupedTypes.get(scanType.category) ?? [];
    group.push(scanType);
    groupedTypes.set(scanType.category, group);
  }
  const statsMap = new Map(stats.map((s) => [s.scan_type, s.count]));

  if (activeScanType) {
    const count = statsMap.get(activeScanType.name) ?? 0;
    const spends = spendsPoints(activeScanType.category);
    const showPoints = pointsEnabled && activeScanType.points > 0;
    const resultPoints = lastScanResult?.scan?.points ?? 0;
    // Shown big so staff can check the code against the face in front of them.
    const person = lastScanResult?.success
      ? lastScanResult.scan?.person
      : undefined;
    const tone = lastScanResult && TONE_ICONS[lastScanResult.tone];
    return (
      <div className="w-full md:flex md:items-start md:gap-2">
        {/* Beside the heading on web, like the other back buttons; labelled on phones. */}
        <button
          type="button"
          onClick={() => setActiveScanType(null)}
          aria-label="Back to scan types"
          className="-ml-2 flex h-9 shrink-0 items-center gap-1 rounded-full pr-3 pl-1 text-sm font-light text-ink transition-colors hover:bg-ink/5 active:scale-[0.98] md:-ml-3 md:size-9 md:justify-center md:p-0"
        >
          <IconChevronLeft className="size-5" strokeWidth={1.5} />
          <span className="md:hidden">Scan types</span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="mt-3 flex items-center gap-3 md:mt-0">
            <h1 className="min-w-0 truncate text-2xl font-light tracking-tight text-ink">
              {activeScanType.display_name}
            </h1>
            {showPoints && (
              <PointsPill scanType={activeScanType} pointsName={pointsName} />
            )}
          </div>
          <p className="mt-1 text-sm font-light text-ink/65">
            Point the camera at a hacker&apos;s QR code
          </p>

          <div
            data-hacker-keep-black
            className="relative mt-6 aspect-square w-full overflow-hidden rounded-xl bg-black"
          >
            {error ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="space-y-3 text-ink/85">
                  <IconAlertCircle
                    className="mx-auto size-8"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm font-light">{error}</p>
                </div>
              </div>
            ) : (
              <>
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
                    className={cn(
                      "size-56 rounded-xl border-2",
                      !showPoints
                        ? "border-ink/25"
                        : spends
                          ? "border-red-400"
                          : "border-emerald-400",
                    )}
                    style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.5)" }}
                  />
                </div>
              </>
            )}

            {lastScanResult && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-canvas/95 px-6 text-center">
                {person ? (
                  <>
                    <Avatar className="size-20 rounded-full ring-4 ring-emerald-400">
                      <AvatarImage
                        src={person.photo_url}
                        alt=""
                        className="object-cover"
                      />
                      <AvatarFallback className="rounded-full bg-surface-2">
                        <IconUser
                          aria-hidden
                          className="size-9 text-ink/65"
                          strokeWidth={1.5}
                        />
                      </AvatarFallback>
                    </Avatar>
                    <p className="max-w-full text-xl font-normal break-words text-ink">
                      {person.name}
                    </p>
                    {person.under_18 && (
                      <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-sm font-medium text-amber-300 theme-light:text-amber-700">
                        <IconAlertTriangle
                          aria-hidden
                          className="size-4"
                          strokeWidth={1.75}
                        />
                        Under 18 (on application)
                      </p>
                    )}
                  </>
                ) : (
                  tone && (
                    <tone.Icon
                      className={cn("size-12", tone.className)}
                      strokeWidth={1.5}
                    />
                  )
                )}
                <p className="text-lg font-normal text-ink">
                  {lastScanResult.message}
                </p>
                {lastScanResult.success && resultPoints !== 0 && (
                  <p
                    className={cn(
                      "text-2xl font-medium tabular-nums",
                      resultPoints > 0 ? "text-emerald-400" : "text-red-400",
                    )}
                  >
                    {resultPoints > 0
                      ? `+${resultPoints}`
                      : `−${Math.abs(resultPoints)}`}{" "}
                    {pointsName}
                  </p>
                )}
                {lastScanResult.success &&
                  lastScanResult.scan?.balance !== undefined && (
                    <p className="text-sm font-light text-ink/65">
                      Remaining balance: {lastScanResult.scan.balance}{" "}
                      {pointsName}
                    </p>
                  )}
                {lastScanResult.success && lastScanResult.scan?.meal_group && (
                  <p className="text-sm font-medium text-ink">
                    Meal group: {lastScanResult.scan.meal_group}
                  </p>
                )}
                <button
                  type="button"
                  onClick={clearLastResult}
                  className="mt-2 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-tide px-6 text-sm font-medium text-white transition-transform active:scale-[0.98]"
                >
                  <IconScan className="size-4.5" strokeWidth={1.5} />
                  Scan next
                </button>
              </div>
            )}
          </div>

          <p className="mt-4 text-center text-xs font-light text-ink/65">
            {count} scanned
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <h1 className="text-2xl font-light tracking-tight text-ink">Scanner</h1>
      <p className="mt-1 text-sm font-light text-ink/65">
        Choose what you&apos;re scanning for
      </p>

      {loading && scanTypes.length === 0 ? (
        <div className="mt-6 space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      ) : activeTypes.length === 0 ? (
        <p className="mt-8 text-sm font-light text-ink/65">
          No active scan types configured. Ask a super admin to set them up.
        </p>
      ) : (
        <div className="mt-6 space-y-3">
          {Array.from(groupedTypes, ([category, types]) => (
            <details
              key={category}
              className="group/folder overflow-hidden rounded-xl border border-ink/10"
            >
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/50 [&::-webkit-details-marker]:hidden">
                <IconFolder
                  className="size-5 shrink-0 text-ink"
                  strokeWidth={1.5}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-normal text-ink">
                    {CATEGORY_LABELS[category] ?? category}
                  </span>
                  <span className="block text-xs font-light text-ink/65">
                    {types.length} {types.length === 1 ? "option" : "options"}
                  </span>
                </span>
                <IconChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-ink/65 transition-transform group-open/folder:rotate-90 motion-reduce:transition-none"
                  strokeWidth={1.5}
                />
              </summary>
              <ul className="mr-3 mb-3 ml-7.5">
                {types.map((scanType: ScanType) => {
                  const Icon =
                    CATEGORY_ICONS[scanType.category] ?? IconUserCheck;
                  const count = statsMap.get(scanType.name) ?? 0;
                  return (
                    <li
                      key={scanType.name}
                      className="relative pl-6 before:absolute before:top-0 before:left-0 before:h-full before:border-l before:border-ink/15 last:before:h-1/2 after:absolute after:top-1/2 after:left-0 after:w-4 after:border-t after:border-ink/15"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveScanType(scanType)}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-ink/5 active:scale-[0.99]"
                      >
                        <Icon
                          className="size-4.5 shrink-0 text-ink"
                          strokeWidth={1.5}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-normal text-ink">
                            {scanType.display_name}
                          </span>
                          <span className="block text-xs font-light text-ink/65">
                            {CATEGORY_LABELS[scanType.category] ??
                              scanType.category}{" "}
                            · {count} scanned
                          </span>
                        </span>
                        {pointsEnabled && scanType.points > 0 && (
                          <PointsPill scanType={scanType} />
                        )}
                        <IconChevronRight
                          className="size-4 shrink-0 text-ink/65"
                          strokeWidth={1.5}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
