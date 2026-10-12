import { useSearchParams } from "react-router";

import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { MyCodeView } from "./components/MyCodeView";
import { ScannerView } from "./components/ScannerView";

type ScanTab = "code" | "scanner";

const TABS: { value: ScanTab; label: string }[] = [
  { value: "code", label: "My Code" },
  { value: "scanner", label: "Scanner" },
];

// Uniform inset (rem) around the sliding pill — matches the track's padding
// (p-1) and the pill's inset-y, mirroring the bottom nav in HackerLayout.
const TAB_PAD = 0.25;

// Mobile: hug the top so the whole view fits without scrolling (the QR city
// shrinks to the room left, see --scan-chrome in MyCodeView). Desktop: centre
// it in the viewport, never closer than 4rem to the top.
const PAGE_CLASS =
  "mx-auto flex w-full max-w-2xl flex-col px-5 pt-6 pb-4 md:min-h-svh md:justify-center md:px-10 md:py-16";

export default function ScanPage() {
  const { user } = useUserStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const tab: ScanTab =
    isAdmin && searchParams.get("tab") === "scanner" ? "scanner" : "code";
  const activeIndex = TABS.findIndex((t) => t.value === tab);

  const handleTabChange = (next: ScanTab) => {
    setSearchParams(next === "scanner" ? { tab: "scanner" } : {}, {
      replace: true,
    });
  };

  if (!isAdmin) {
    return (
      <div className={cn(PAGE_CLASS, "[--scan-reserve:25rem]")}>
        <MyCodeView />
      </div>
    );
  }

  return (
    <div className={cn(PAGE_CLASS, "[--scan-reserve:29rem]")}>
      {/* Admins toggle between their own QR code and the mobile scanner */}
      <div className="relative mx-auto flex w-full max-w-xs rounded-full bg-surface p-1">
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-full bg-ink/10 transition-all duration-300 ease-out"
          style={{
            top: `${TAB_PAD}rem`,
            bottom: `${TAB_PAD}rem`,
            left: `calc(${TAB_PAD}rem + ${activeIndex} * (100% - ${2 * TAB_PAD}rem) / ${TABS.length})`,
            width: `calc((100% - ${2 * TAB_PAD}rem) / ${TABS.length})`,
          }}
        />
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => handleTabChange(value)}
            aria-pressed={tab === value}
            className={cn(
              "relative z-10 flex-1 rounded-full py-2 text-sm transition-colors active:scale-[0.98]",
              tab === value ? "font-medium text-ink" : "font-light text-ink/65",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "scanner" ? <ScannerView /> : <MyCodeView />}
      </div>
    </div>
  );
}
