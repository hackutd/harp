import { IconWallet } from "@tabler/icons-react";
import { type MouseEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import Session from "supertokens-auth-react/recipe/session";

import { getRequest } from "@/shared/lib/api";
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
  const [walletAvailableForUser, setWalletAvailableForUser] = useState<
    string | null
  >(null);
  const [application, setApplication] = useState<Application | null>(null);

  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const pointsEnabled = usePointsConfigStore((s) => s.pointsEnabled);
  const fetchPointsConfig = usePointsConfigStore((s) => s.fetchPointsConfig);

  useEffect(() => {
    const controller = new AbortController();
    void getRequest<Application>(
      "/applications/me",
      "application",
      controller.signal,
    ).then((res) => {
      if (res.status === 200 && res.data) setApplication(res.data);
    });
    fetchPointsConfig(controller.signal);
    return () => controller.abort();
  }, [fetchPointsConfig]);

  useEffect(() => {
    if (!user?.id || !isIOS()) return;

    const controller = new AbortController();
    void getAppleWalletStatus(controller.signal).then((response) => {
      if (response.status === 200 && response.data?.available) {
        setWalletAvailableForUser(user.id);
      }
    });

    return () => controller.abort();
  }, [user?.id]);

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

  return (
    <div className={cn("flex flex-col items-center justify-center", className)}>
      <h1 className="text-2xl font-light tracking-tight text-ink">QR Code</h1>
      <p className="mt-1 text-center text-sm font-light text-ink/65">
        Show this at check-in, meals, and events
      </p>

      {user?.id ? (
        <QrCity value={user.id} className="mt-8" />
      ) : (
        <p className="mt-8 text-sm font-light text-ink/65">
          Sign in to view your code.
        </p>
      )}

      {user?.email && (
        <p className="mt-6 text-xs font-light text-ink/65">{user.email}</p>
      )}

      <div className="mt-5 flex w-full max-w-xs divide-x divide-ink/10 *:flex-1">
        {/* Hidden entirely when super admins turn the points system off */}
        {pointsEnabled && (
          <div className={TILE_CLASS}>
            <span className={TILE_VALUE_CLASS}>{application?.points ?? 0}</span>
            <span className={TILE_LABEL_CLASS}>{pointsName}</span>
          </div>
        )}
        {/* Assigned at check-in, so a dash until then */}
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
      </div>

      {walletAvailableForUser === user?.id && (
        <a
          href={APPLE_WALLET_PASS_URL}
          onClick={handleAddToWallet}
          className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-tide px-5 text-sm font-medium text-white transition-colors active:bg-tide-hover"
          aria-label="Add this hacker pass to Apple Wallet"
        >
          <IconWallet className="size-5" aria-hidden="true" />
          Add to Apple Wallet
        </a>
      )}
    </div>
  );
}
