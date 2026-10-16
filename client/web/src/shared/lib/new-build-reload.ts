import { reloadOnce } from "@/shared/lib/stale-chunk-reload";

/**
 * Picks up a deploy when a long-lived page comes back to the foreground.
 *
 * A home-screen PWA is usually suspended rather than closed, so resuming it
 * keeps running the build it launched with. Old chunks stay in the service
 * worker's runtime cache, so nothing forces the stale-chunk reload either, and
 * the old client can go on calling an API that has since changed. The service
 * worker is no signal: sw.js is byte-identical across most deploys.
 *
 * On resume the current shell (served no-cache) is fetched and its entry
 * script compared with the one this page booted from; a different hash means a
 * new build, and a reload picks it up.
 */
const CHECK_INTERVAL_MS = 5 * 60_000;
const ENTRY_SCRIPT = /<script[^>]*\ssrc="([^"]*\/assets\/index-[^"]+\.js)"/;

export function entryScriptSrc(html: string): string | null {
  return html.match(ENTRY_SCRIPT)?.[1] ?? null;
}

async function latestEntryScriptSrc(): Promise<string | null> {
  try {
    // Not the API client: this reads the HTML shell, not a /v1 JSON envelope.
    const res = await fetch("/", { cache: "no-store" });
    if (!res.ok) return null;
    return entryScriptSrc(await res.text());
  } catch {
    return null; // offline: keep running the build we have
  }
}

export function installNewBuildReload(): void {
  const current = document
    .querySelector('script[type="module"][src*="/assets/index-"]')
    ?.getAttribute("src");
  if (!current) return; // dev server: no hashed entry to compare

  let lastCheck = Date.now();
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastCheck < CHECK_INTERVAL_MS) return;
    lastCheck = Date.now();

    const latest = await latestEntryScriptSrc();
    if (latest && latest !== current) reloadOnce();
  });
}
