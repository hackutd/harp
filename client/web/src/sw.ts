/// <reference lib="webworker" />
import { ExpirationPlugin } from "workbox-expiration";
import { precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

import { branding } from "@/branding";
import {
  NOTIFICATION_NAVIGATE,
  NOTIFICATION_URL_REQUEST,
} from "@/shared/push/notification-navigation";

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Only stable files (icons, fonts) are precached. The HTML shell is never
// cached here so every open of the app fetches the current build's index.html,
// and the fingerprinted bundles are cached lazily below rather than precached:
// a precache is rewritten on every deploy and drops the previous build's
// chunks, which breaks tabs that are still running that build when they next
// lazy-load a route. The runtime cache keeps old chunks until they expire.
precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
  ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith("/assets/"),
  new CacheFirst({
    cacheName: "harp-assets",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 600,
        maxAgeSeconds: 30 * 24 * 60 * 60,
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

interface PushPayload {
  id?: string;
  title?: string;
  body?: string;
  url?: string;
}

const DEFAULT_NOTIFICATION_URL = "/app";
const PENDING_NOTIFICATION_TTL_MS = 30_000;

// The URL a notification tap launched a new window for, until that window asks.
let pendingNotificationUrl: string | null = null;
let releasePendingNotification: (() => void) | null = null;

function resolveSameOriginNotificationUrl(value?: string): string {
  if (!value) return DEFAULT_NOTIFICATION_URL;

  try {
    const resolved = new URL(value, self.location.origin);
    if (resolved.origin !== self.location.origin) {
      return DEFAULT_NOTIFICATION_URL;
    }

    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return DEFAULT_NOTIFICATION_URL;
  }
}

self.addEventListener("push", (event) => {
  let data: PushPayload = {};
  if (event.data) {
    try {
      data = event.data.json() as PushPayload;
    } catch {
      data = { body: event.data.text() };
    }
  }

  const title = data.title ?? branding.appName;
  const options: NotificationOptions = {
    body: data.body ?? "",
    data: { url: resolveSameOriginNotificationUrl(data.url), id: data.id },
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string } | undefined;
  const url = resolveSameOriginNotificationUrl(data?.url);

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const open = allClients.find((client) => "focus" in client) as
        | WindowClient
        | undefined;
      if (open) {
        await open.focus();
        open.postMessage({ type: NOTIFICATION_NAVIGATE, url });
        return;
      }

      pendingNotificationUrl = url;
      await self.clients.openWindow(url);
      // Stay alive until the new window asks for the URL, or give up on it so a
      // later, unrelated launch is not sent there.
      await new Promise<void>((resolve) => {
        releasePendingNotification = resolve;
        setTimeout(resolve, PENDING_NOTIFICATION_TTL_MS);
      });
      pendingNotificationUrl = null;
    })(),
  );
});

// A window launched by a notification tap asks for the URL once it has loaded.
self.addEventListener("message", (event) => {
  if (event.data?.type !== NOTIFICATION_URL_REQUEST) return;
  if (pendingNotificationUrl) {
    event.source?.postMessage({
      type: NOTIFICATION_NAVIGATE,
      url: pendingNotificationUrl,
    });
  }
  pendingNotificationUrl = null;
  releasePendingNotification?.();
});
