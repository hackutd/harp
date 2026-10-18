// Shared subscribe/unsubscribe flow used by both the one-time prompt and the
// always-available toggle. Import from ./api and ./client directly (not the
// barrel) to avoid a circular import with index.ts.

import { toast } from "sonner";

import { detectPlatform, isStandalone } from "@/shared/install/platform";
import type { ApiResponse } from "@/types";

import { getVapidPublicKey, subscribePush, unsubscribePush } from "./api";
import {
  extractKeys,
  getCurrentSubscription,
  subscribeToPush,
  unsubscribeFromPush,
} from "./client";

// localStorage keys shared across the push module. The one-time prompt flag
// lives in @/shared/onboarding (STEP_KEYS.push) alongside the rest of the
// onboarding chain.
export const PUSH_ENDPOINT_KEY = "push-endpoint-v1";

export type EnablePushResult = "granted" | "denied" | "error";

const REQUEST_TIMEOUT_MS = 12_000;

// The API scales to zero, so the first call after a quiet spell can stall or
// fail while Cloud Run and Neon wake up. Each call gets a time limit and one
// retry; all three push endpoints are idempotent.
async function withRetry<T>(
  call: (signal: AbortSignal) => Promise<ApiResponse<T>>,
): Promise<ApiResponse<T>> {
  const res = await call(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
  if (res.status !== 0 && res.status < 500) return res;
  return call(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
}

let vapidKeyRequest: Promise<string | null> | null = null;

// Called as soon as the prompt shows, so a cold server is already awake by
// the time the user taps. A failed fetch is forgotten so the next one retries.
export function loadVapidPublicKey(): Promise<string | null> {
  vapidKeyRequest ??= withRetry((signal) => getVapidPublicKey(signal)).then(
    (res) => {
      if (res.status === 200 && res.data) return res.data.public_key;
      vapidKeyRequest = null;
      return null;
    },
  );
  return vapidKeyRequest;
}

// Requests permission, creates a browser push subscription, and registers it
// with the backend. Never throws: the outcome is returned for the caller to
// surface (see toastPushResult).
export async function enablePushSubscription(): Promise<EnablePushResult> {
  try {
    // First, so it still runs inside the tap that iOS requires.
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return "denied";
    }

    const publicKey = await loadVapidPublicKey();
    if (!publicKey) {
      return "error";
    }

    const subscription = await subscribeToPush(publicKey);
    const { endpoint, p256dh, auth } = extractKeys(subscription);

    const subRes = await withRetry((signal) =>
      subscribePush(
        { endpoint, p256dh, auth, user_agent: navigator.userAgent },
        signal,
      ),
    );

    if (subRes.status !== 204 && subRes.status !== 200) {
      // Leave no orphan behind: a browser subscription the server never stored
      // would make the toggle read "on" after a reload while nothing can reach it.
      await subscription.unsubscribe().catch(() => undefined);
      return "error";
    }

    localStorage.setItem(PUSH_ENDPOINT_KEY, endpoint);
    return "granted";
  } catch {
    // pushManager.subscribe rejects when the push service is unreachable
    // (no Google Play services, Brave with Google push off, Apple hiccups).
    return "error";
  }
}

// Removes the backend registration and tears down the browser subscription.
export async function disablePushSubscription(): Promise<void> {
  const sub = await getCurrentSubscription();
  const endpoint = sub?.endpoint ?? localStorage.getItem(PUSH_ENDPOINT_KEY);

  if (endpoint) {
    await withRetry((signal) => unsubscribePush(endpoint, signal));
  }
  await unsubscribeFromPush();
  localStorage.removeItem(PUSH_ENDPOINT_KEY);
}

// The OS asks only once, so a blocked user has to find the switch themselves,
// and a home-screen app's switch is not in the browser's site settings.
function blockedHelp(): string {
  if (isStandalone()) {
    if (detectPlatform() === "ios") {
      return "Turn them on in Settings → Notifications, under this app's name.";
    }
    if (detectPlatform() === "android") {
      return "Long-press the app icon, tap App info → Notifications, and allow them.";
    }
  }
  return "Allow notifications for this site in your browser settings to receive updates.";
}

export function toastPushResult(result: EnablePushResult): void {
  if (result === "granted") {
    toast.success("Notifications enabled");
  } else if (result === "denied") {
    toast.error("Notifications blocked", { description: blockedHelp() });
  } else {
    toast.error("Couldn't enable notifications. Please try again.");
  }
}
