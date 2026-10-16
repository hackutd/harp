import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { entryScriptSrc, installNewBuildReload } from "./new-build-reload";

const reloadOnce = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/stale-chunk-reload", () => ({ reloadOnce }));

const shell = (hash: string) =>
  `<!doctype html><html><head>
    <script type="module" crossorigin src="/assets/index-${hash}.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-react-abc.js">
    <script id="vite-plugin-pwa:register-sw" src="/registerSW.js"></script>
  </head><body><div id="root"></div></body></html>`;

describe("entryScriptSrc", () => {
  it("finds the hashed entry script in a built shell", () => {
    expect(entryScriptSrc(shell("-17bxLbN"))).toBe("/assets/index--17bxLbN.js");
  });

  it("returns null for the dev server shell", () => {
    expect(
      entryScriptSrc('<script type="module" src="/src/main.tsx"></script>'),
    ).toBeNull();
  });
});

describe("installNewBuildReload", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let onVisibilityChange: () => Promise<void>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    // Capture the handler instead of attaching it, so tests don't share one.
    const listen = vi
      .spyOn(document, "addEventListener")
      .mockImplementation(() => {});

    const script = document.createElement("script");
    script.type = "module";
    script.setAttribute("src", "/assets/index-old.js");
    document.head.append(script);

    installNewBuildReload();
    onVisibilityChange = listen.mock.calls[0][1] as () => Promise<void>;
  });

  afterEach(() => {
    vi.useRealTimers();
    document.head.innerHTML = "";
  });

  it("reloads when the server's shell points at a new build", async () => {
    vi.advanceTimersByTime(6 * 60_000);
    fetchMock.mockResolvedValue(new Response(shell("new")));
    await onVisibilityChange();
    expect(fetchMock).toHaveBeenCalledWith("/", { cache: "no-store" });
    expect(reloadOnce).toHaveBeenCalledOnce();
  });

  it("stays put when the build is unchanged", async () => {
    vi.advanceTimersByTime(6 * 60_000);
    fetchMock.mockResolvedValue(new Response(shell("old")));
    await onVisibilityChange();
    expect(reloadOnce).not.toHaveBeenCalled();
  });

  it("stays put when offline", async () => {
    vi.advanceTimersByTime(6 * 60_000);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await onVisibilityChange();
    expect(reloadOnce).not.toHaveBeenCalled();
  });

  it("does not check again within the throttle window", async () => {
    await onVisibilityChange();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
