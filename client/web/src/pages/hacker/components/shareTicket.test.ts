import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isTouchDevice,
  linkedInShareURL,
  renderUntil,
  shareTicketImage,
  TICKET_FILE_NAME,
} from "./shareTicket";

const file = new File(["jpg"], TICKET_FILE_NAME, { type: "image/jpeg" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubNavigator(overrides: Partial<Navigator>) {
  vi.stubGlobal("navigator", { ...navigator, ...overrides });
}

describe("linkedInShareURL", () => {
  it("opens a LinkedIn post that ends with the share link", () => {
    const url = new URL(linkedInShareURL("https://harp.hackutd.co/t/abc"));
    expect(url.origin + url.pathname).toBe("https://www.linkedin.com/feed/");
    expect(url.searchParams.get("shareActive")).toBe("true");
    expect(url.searchParams.get("text")).toBe(
      "⟩_ ACCESS GRANTED: HackUTD Zero Day! 🎟️ See you at UTD November 7-8.\n\nhttps://harp.hackutd.co/t/abc",
    );
  });
});

describe("isTouchDevice", () => {
  it("is a touch screen that can share files", () => {
    stubNavigator({ canShare: () => true });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(hover: none) and (pointer: coarse)",
    }));
    expect(isTouchDevice()).toBe(true);
  });

  it("is not a desktop, even one whose browser can share", () => {
    stubNavigator({ canShare: () => true });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(isTouchDevice()).toBe(false);
  });

  it("is not a touch screen whose browser can't share at all", () => {
    stubNavigator({ canShare: undefined });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(isTouchDevice()).toBe(false);
  });
});

describe("shareTicketImage", () => {
  it("hands the image and the post text to the share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    stubNavigator({ canShare: () => true, share });
    await expect(shareTicketImage(file)).resolves.toBe(true);
    expect(share).toHaveBeenCalledWith({
      files: [file],
      text: "⟩_ ACCESS GRANTED: HackUTD Zero Day! 🎟️ See you at UTD November 7-8.",
    });
  });

  it("is a no-op when files can't be shared, so the caller falls back", async () => {
    const share = vi.fn();
    stubNavigator({ canShare: () => false, share });
    await expect(shareTicketImage(file)).resolves.toBe(false);
    expect(share).not.toHaveBeenCalled();
  });

  it("treats closing the sheet as done", async () => {
    stubNavigator({
      canShare: () => true,
      share: () => Promise.reject(new DOMException("cancelled", "AbortError")),
    });
    await expect(shareTicketImage(file)).resolves.toBe(true);
  });

  it("surfaces other share failures", async () => {
    stubNavigator({
      canShare: () => true,
      share: () => Promise.reject(new Error("no sheet")),
    });
    await expect(shareTicketImage(file)).rejects.toThrow("no sheet");
  });
});

describe("renderUntil", () => {
  it("renders again until the shot has its images", async () => {
    const render = vi
      .fn()
      .mockResolvedValueOnce("text only")
      .mockResolvedValueOnce("text only")
      .mockResolvedValue("with art");
    await expect(renderUntil(render, (s) => s === "with art")).resolves.toBe(
      "with art",
    );
    expect(render).toHaveBeenCalledTimes(3);
  });

  it("settles for the last shot rather than never finishing", async () => {
    const render = vi.fn().mockResolvedValue("text only");
    await expect(renderUntil(render, () => false, 4)).resolves.toBe(
      "text only",
    );
    expect(render).toHaveBeenCalledTimes(4);
  });
});
