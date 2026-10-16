// Notification clicks are routed by the app itself, not the service worker:
// iOS Home Screen apps reject WindowClient.navigate() and may open the start
// URL instead of the one passed to clients.openWindow(). So src/sw.ts focuses
// an open window and tells it where to go, and a freshly launched window asks
// the worker whether a tap is waiting for it.

export const NOTIFICATION_NAVIGATE = "notification-navigate";
export const NOTIFICATION_URL_REQUEST = "notification-url-request";

export function installNotificationNavigation(
  navigate: (url: string) => void,
): void {
  if (!("serviceWorker" in navigator)) return;

  navigator.serviceWorker.addEventListener("message", (event) => {
    const data = event.data as { type?: string; url?: unknown } | null;
    if (data?.type === NOTIFICATION_NAVIGATE && typeof data.url === "string") {
      navigate(data.url);
    }
  });

  void navigator.serviceWorker.ready.then((reg) =>
    reg.active?.postMessage({ type: NOTIFICATION_URL_REQUEST }),
  );
}
