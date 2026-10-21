import type { CSSProperties } from "react";
import { useSearchParams } from "react-router";

import { ConnectScanner } from "@/components/ConnectScanner";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { MyCodeView } from "./components/MyCodeView";
import { ScannerView } from "./components/ScannerView";

// "scanner" is the admins' event scanner (check-in, meals); "connect" opens
// someone's directory card or a sponsor's booth.
type ScanTab = "code" | "connect" | "scanner";

const TABS: { value: ScanTab; label: string; adminOnly?: boolean }[] = [
  { value: "code", label: "My Code" },
  { value: "connect", label: "Connect" },
  { value: "scanner", label: "Scanner", adminOnly: true },
];

// Uniform inset (rem) around the sliding pill — matches the track's padding
// (p-1) and the pill's inset-y, mirroring the bottom nav in HackerLayout.
const TAB_PAD = 0.25;

// Mobile: hug the top so the whole view fits without scrolling (the QR city
// shrinks to the room left, see --scan-chrome in MyCodeView). Desktop: a top
// offset that roughly centres My Code (~44rem tall), never under 4rem. Not
// justify-center, which moved the toggle whenever the tab's height changed.
const PAGE_CLASS =
  "mx-auto flex w-full max-w-2xl flex-col px-5 pt-6 pb-4 md:px-10 md:pt-[max(4rem,calc(50svh-22rem))] md:pb-16";

export default function ScanPage() {
  const { user } = useUserStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const tabs = TABS.filter((t) => isAdmin || !t.adminOnly);
  const tab: ScanTab =
    tabs.find((t) => t.value === searchParams.get("tab"))?.value ?? "code";
  const activeIndex = tabs.findIndex((t) => t.value === tab);

  const handleTabChange = (next: ScanTab) => {
    setSearchParams(next === "code" ? {} : { tab: next }, {
      replace: true,
    });
  };

  return (
    <div className={cn(PAGE_CLASS, "[--scan-reserve:29rem]")}>
      {/* Toggle between your own QR code and the scanners */}
      <div className="relative mx-auto flex w-full max-w-xs rounded-full bg-surface p-1">
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-full bg-ink/10 transition-all duration-300 ease-out"
          style={{
            top: `${TAB_PAD}rem`,
            bottom: `${TAB_PAD}rem`,
            left: `calc(${TAB_PAD}rem + ${activeIndex} * (100% - ${2 * TAB_PAD}rem) / ${tabs.length})`,
            width: `calc((100% - ${2 * TAB_PAD}rem) / ${tabs.length})`,
          }}
        />
        {tabs.map(({ value, label }) => (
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
        {tab === "scanner" ? (
          <ScannerView />
        ) : tab === "connect" ? (
          // Same heading, one-line caption and square as MyCodeView, so the
          // camera opens right where the QR was instead of jumping up.
          <div
            className="flex flex-col items-center"
            style={
              {
                "--scan-chrome":
                  "calc(var(--scan-reserve) + env(safe-area-inset-bottom))",
              } as CSSProperties
            }
          >
            <h1 className="text-2xl font-light tracking-tight text-ink">
              Connect
            </h1>
            <p className="mt-1 text-center text-sm font-light text-ink/65">
              Scan someone&apos;s code or a sponsor&apos;s booth
            </p>
            <ConnectScanner className="mt-8 max-w-[min(440px,max(12rem,100svh-var(--scan-chrome)))] md:max-w-[440px]" />
          </div>
        ) : (
          <MyCodeView />
        )}
      </div>
    </div>
  );
}
