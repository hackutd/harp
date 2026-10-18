import { describe, expect, it } from "vitest";

import { safeExternalURL } from "./external-url";

describe("safeExternalURL", () => {
  it("keeps http and https URLs", () => {
    expect(safeExternalURL("https://example.com/a?b=1")).toBe(
      "https://example.com/a?b=1",
    );
    expect(safeExternalURL(" HTTP://example.com ")).toBe("HTTP://example.com");
  });

  it("drops script and other non-web schemes", () => {
    expect(safeExternalURL("javascript:alert(1)")).toBeNull();
    expect(safeExternalURL(" JavaScript:alert(document.cookie)")).toBeNull();
    expect(safeExternalURL("java\tscript:alert(1)")).toBeNull();
    expect(
      safeExternalURL("data:text/html,<script>alert(1)</script>"),
    ).toBeNull();
    expect(safeExternalURL("vbscript:msgbox(1)")).toBeNull();
  });

  it("drops empty and relative values", () => {
    expect(safeExternalURL(undefined)).toBeNull();
    expect(safeExternalURL(null)).toBeNull();
    expect(safeExternalURL("   ")).toBeNull();
    expect(safeExternalURL("/app")).toBeNull();
    expect(safeExternalURL("example.com")).toBeNull();
  });
});
