import { afterEach, describe, expect, it, vi } from "vitest";

import { saveQrPng } from "./qr-code";

// jsdom has no canvas, so stand in a tiny one that records dark modules.
function stubCanvas() {
  const fills: number[] = [];
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "canvas")
      return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    return {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: "", fillRect: () => fills.push(1) }),
      toDataURL: () => `data:image/png;base64,${btoa("png")}`,
    };
  }) as typeof document.createElement);
  return fills;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("saveQrPng", () => {
  it("hands phones the PNG through the share sheet", async () => {
    const fills = stubCanvas();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { canShare: () => true, share });

    await saveQrPng("https://harp.example/u/abc", "my_qr.png");

    expect(fills.length).toBeGreaterThan(1); // the white square, then modules
    const file = share.mock.calls[0][0].files[0] as File;
    expect(file.name).toBe("my_qr.png");
    expect(file.type).toBe("image/png");
  });

  it("downloads when the browser can't share files", async () => {
    stubCanvas();
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:x",
      revokeObjectURL: () => {},
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    await saveQrPng("https://harp.example/u/abc", "my_qr.png");

    expect(click).toHaveBeenCalledOnce();
  });
});
