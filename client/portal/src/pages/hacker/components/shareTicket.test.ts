import { describe, expect, it } from "vitest";

import { linkedInShareURL } from "./shareTicket";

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
