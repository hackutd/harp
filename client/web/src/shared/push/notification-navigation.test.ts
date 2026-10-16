import { afterEach, describe, expect, it, vi } from "vitest";

import {
  installNotificationNavigation,
  NOTIFICATION_NAVIGATE,
  NOTIFICATION_URL_REQUEST,
} from "./notification-navigation";

function stubServiceWorker() {
  const container = new EventTarget();
  const active = { postMessage: vi.fn() };
  Object.assign(container, { ready: Promise.resolve({ active }) });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: container,
  });
  const send = (data: unknown) =>
    container.dispatchEvent(new MessageEvent("message", { data }));
  return { active, send };
}

describe("installNotificationNavigation", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("navigates to the URL the service worker sends", () => {
    const { send } = stubServiceWorker();
    const navigate = vi.fn();
    installNotificationNavigation(navigate);

    send({ type: NOTIFICATION_NAVIGATE, url: "/app/schedule" });

    expect(navigate).toHaveBeenCalledWith("/app/schedule");
  });

  it("ignores unrelated or malformed messages", () => {
    const { send } = stubServiceWorker();
    const navigate = vi.fn();
    installNotificationNavigation(navigate);

    send({ type: "something-else", url: "/app" });
    send({ type: NOTIFICATION_NAVIGATE, url: 42 });
    send(null);

    expect(navigate).not.toHaveBeenCalled();
  });

  it("asks the worker for a pending notification URL on launch", async () => {
    const { active } = stubServiceWorker();
    installNotificationNavigation(vi.fn());

    await vi.waitFor(() =>
      expect(active.postMessage).toHaveBeenCalledWith({
        type: NOTIFICATION_URL_REQUEST,
      }),
    );
  });
});
