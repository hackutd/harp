import { beforeEach, describe, expect, it, vi } from "vitest";

import { isPushApplicable } from "./steps";

const env = vi.hoisted(() => ({
  platform: "desktop" as "ios" | "android" | "desktop",
  standalone: false,
  supported: true,
}));
vi.mock("@/shared/install/platform", () => ({
  detectPlatform: () => env.platform,
  isStandalone: () => env.standalone,
}));
vi.mock("@/shared/push/client", () => ({
  isPushSupported: () => env.supported,
}));

function setPermission(permission: NotificationPermission) {
  vi.stubGlobal("Notification", { permission });
}

beforeEach(() => {
  env.platform = "desktop";
  env.standalone = false;
  env.supported = true;
  setPermission("default");
});

describe("isPushApplicable", () => {
  it("prompts in a desktop browser tab", () => {
    expect(isPushApplicable()).toBe(true);
  });

  it.each(["ios", "android"] as const)(
    "prompts on %s only once installed to the home screen",
    (platform) => {
      env.platform = platform;
      expect(isPushApplicable()).toBe(false);
      env.standalone = true;
      expect(isPushApplicable()).toBe(true);
    },
  );

  it("skips when permission is already answered", () => {
    setPermission("granted");
    expect(isPushApplicable()).toBe(false);
    setPermission("denied");
    expect(isPushApplicable()).toBe(false);
  });

  it("skips when the browser has no web push", () => {
    env.supported = false;
    expect(isPushApplicable()).toBe(false);
  });
});
