import { IconDownload, IconRefresh } from "@tabler/icons-react";
import {
  type CSSProperties,
  type MouseEvent,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";
import Session from "supertokens-auth-react/recipe/session";

import addToAppleWalletSrc from "@/assets/add-to-apple-wallet.svg";
import { getRequest } from "@/shared/lib/api";
import { personCodeURL } from "@/shared/lib/connect-code";
import { saveQrPng } from "@/shared/lib/qr-code";
import { cn } from "@/shared/lib/utils";
import { usePointsConfigStore, useUserStore } from "@/shared/stores";
import type { Application } from "@/types";

import { APPLE_WALLET_PASS_URL, getAppleWalletStatus } from "../api";
import { QrCity } from "./QrCity";

function isIOS(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /iPhone|iPod/.test(navigator.userAgent);
}

// Matches the profile page's points / group strip.
const TILE_CLASS = "flex flex-col items-center gap-1.5 px-1 py-2 text-center";
const TILE_VALUE_CLASS =
  "flex h-6 items-center text-xl leading-none font-light text-ink tabular-nums";
const TILE_LABEL_CLASS = "max-w-full truncate text-xs font-normal text-ink";

interface MyCodeViewProps {
  className?: string;
}

export function MyCodeView({ className }: MyCodeViewProps) {
  const { user } = useUserStore();
  // Sponsors use this view too: no application, points, group or wallet pass.
  const sponsor = user?.role === "sponsor";
  const [walletAvailableForUser, setWalletAvailableForUser] = useState<
    string | null
  >(null);
  const [application, setApplication] = useState<Application | null>(null);
  const [applicationLoaded, setApplicationLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const pointsEnabled = usePointsConfigStore((s) => s.pointsEnabled);
  const pointsLoaded = usePointsConfigStore((s) => s.loaded);
  const fetchPointsConfig = usePointsConfigStore((s) => s.fetchPointsConfig);

  useEffect(() => {
    if (sponsor) return;
    const controller = new AbortController();
    void getRequest<Application>(
      "/applications/me",
      "application",
      controller.signal,
    ).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) setApplication(res.data);
      setApplicationLoaded(true);
    });
    fetchPointsConfig(controller.signal);
    return () => controller.abort();
  }, [sponsor, fetchPointsConfig]);

  useEffect(() => {
    if (!user?.id || sponsor || !isIOS()) return;

    const controller = new AbortController();
    void getAppleWalletStatus(controller.signal).then((response) => {
      if (response.status === 200 && response.data?.available) {
        setWalletAvailableForUser(user.id);
      }
    });

    return () => controller.abort();
  }, [user?.id, sponsor]);

  // Anchor navigations bypass the SuperTokens fetch interceptor, so an
  // expired access token would return a JSON error instead of a pass.
  // Refresh the session first, then navigate.
  const handleAddToWallet = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      if (await Session.attemptRefreshingSession()) {
        window.location.assign(APPLE_WALLET_PASS_URL);
      } else {
        toast.error("Your session has expired. Please sign in again.");
      }
    } catch {
      toast.error("Couldn't add the pass to Apple Wallet. Please try again.");
    }
  };

  // Scans don't push to this page, so a hacker refetches to see new points.
  const refreshPoints = async () => {
    setRefreshing(true);
    const res = await getRequest<Application>("/applications/me", "points");
    if (res.status === 200 && res.data) setApplication(res.data);
    else toast.error("Couldn't refresh your points. Please try again.");
    setRefreshing(false);
  };

  const showWallet = walletAvailableForUser === user?.id;

  return (
    <div
      className={cn("flex flex-col items-center", className)}
      style={
        {
          // Everything on this view except the city: page padding, heading,
          // caption, email, tiles and the tab bar inset. Set per page by
          // ScanPage; the wallet button adds its own row when it renders.
          "--scan-chrome": `calc(var(--scan-reserve, 24rem) + ${showWallet ? "4rem" : "0px"} + env(safe-area-inset-bottom))`,
        } as CSSProperties
      }
    >
      <h1 className="text-2xl font-light tracking-tight text-ink">QR Code</h1>
      <p className="mt-1 text-center text-sm font-light text-ink/65">
        {sponsor
          ? "Let hackers and teammates scan this to connect with you"
          : "Show this at check-in, meals, and events"}
      </p>

      {user?.id ? (
        <QrCity
          value={personCodeURL(user.id, user.scanKey)}
          // Phones: cap the square so the view never scrolls; the 12rem
          // floor keeps the QR readable on very short viewports. mt-3 plus the
          // 1rem hint and its mb-1 put the square where Connect's camera opens.
          className="mt-3 mb-3 max-w-[min(440px,max(12rem,100svh-var(--scan-chrome)))] md:max-w-[440px]"
        />
      ) : (
        <p className="mt-8 text-sm font-light text-ink/65">
          Sign in to view your code.
        </p>
      )}

      {user?.email && (
        <p className="mb-3 text-xs font-light text-ink/65">{user.email}</p>
      )}

      {/* Held invisible, at the same height, until the values arrive. Sponsors
          have no points or group, so just the download. */}
      <div
        className={cn(
          "mt-5 flex w-full max-w-xs divide-x divide-ink/10 *:flex-1",
          !sponsor && !(applicationLoaded && pointsLoaded) && "invisible",
        )}
      >
        {/* Hidden entirely when super admins turn the points system off */}
        {!sponsor && pointsEnabled && (
          <button
            type="button"
            onClick={() => void refreshPoints()}
            disabled={refreshing}
            aria-label={`${application?.points ?? 0} ${pointsName}, refresh`}
            className={cn(
              TILE_CLASS,
              // Not rounded: divide-x draws this tile's right border, and a radius curves it.
              "relative transition-colors hover:bg-ink/5",
            )}
          >
            <IconRefresh
              aria-hidden="true"
              className={cn(
                "absolute top-1 right-6 size-3.5 text-ink/50",
                refreshing && "animate-spin",
              )}
              strokeWidth={1.5}
            />
            <span className={TILE_VALUE_CLASS}>{application?.points ?? 0}</span>
            <span className={TILE_LABEL_CLASS}>{pointsName}</span>
          </button>
        )}
        {/* Assigned at check-in, so a dash until then */}
        {!sponsor && (
          <div className={TILE_CLASS}>
            <span className={TILE_VALUE_CLASS}>
              {application?.meal_group ?? (
                <span className="text-ink/40" aria-label="Not assigned yet">
                  –
                </span>
              )}
            </span>
            <span className={TILE_LABEL_CLASS}>Group</span>
          </div>
        )}
        {user?.id && (
          <button
            type="button"
            onClick={() =>
              void saveQrPng(
                personCodeURL(user.id, user.scanKey),
                "my_qr_code.png",
              )
            }
            className={cn(
              TILE_CLASS,
              "rounded-lg transition-colors hover:bg-ink/5",
            )}
          >
            <span className={TILE_VALUE_CLASS}>
              <IconDownload className="size-5" strokeWidth={1.5} />
            </span>
            <span className={TILE_LABEL_CLASS}>Download</span>
          </button>
        )}
      </div>

      {showWallet && (
        // Apple's badge artwork must be shown unmodified: no tint, shadow or dimming.
        <a
          href={APPLE_WALLET_PASS_URL}
          onClick={handleAddToWallet}
          className="mt-5"
        >
          <img
            src={addToAppleWalletSrc}
            alt="Add to Apple Wallet"
            className="h-11 w-auto"
          />
        </a>
      )}
    </div>
  );
}
