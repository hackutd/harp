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
  it("prompts in a desktop or Android browser tab", () => {
    expect(isPushApplicable()).toBe(true);
    env.platform = "android";
    expect(isPushApplicable()).toBe(true);
  });

  it("prompts on iOS only once installed to the home screen", () => {
    env.platform = "ios";
    expect(isPushApplicable()).toBe(false);
    env.standalone = true;
    expect(isPushApplicable()).toBe(true);
  });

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
