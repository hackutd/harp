import { useCallback, useEffect } from "react";

import { useOnboardingStep, wasPrompted } from "@/shared/onboarding";
import { useUserStore } from "@/shared/stores";

import { isPushSupported } from "./client";
import { enablePushSubscription, toastPushResult } from "./subscription";

export interface UsePushPromptResult {
  shouldPrompt: boolean;
  accept: () => Promise<void>;
  dismiss: () => void;
}

export function usePushPrompt(): UsePushPromptResult {
  const user = useUserStore((s) => s.user);
  // Push support, the standalone requirement (iOS 16.4+ only exposes web push
  // to home-screen apps) and "permission still unanswered" are all declared in
  // the onboarding registry, which also re-checks them when the display mode
  // flips — so this step no longer tracks install state itself.
  const { isActive, settle } = useOnboardingStep("push", !!user);

  const accept = useCallback(async () => {
    const result = await enablePushSubscription();
    // Granted, denied or errored — the user has been asked once.
    settle();
    toastPushResult(result);
  }, [settle]);

  // Permission granted outside the prompt (e.g. in Chrome's site settings)
  // makes the step inapplicable, so nothing would ever subscribe this device.
  // Do it once, silently: requestPermission resolves at once when granted.
  useEffect(() => {
    if (
      user &&
      isPushSupported() &&
      Notification.permission === "granted" &&
      !wasPrompted("push")
    ) {
      void enablePushSubscription().then(settle);
    }
  }, [user, settle]);

  return { shouldPrompt: isActive, accept, dismiss: settle };
}
