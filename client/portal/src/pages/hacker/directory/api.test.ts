import { describe, expect, it, vi } from "vitest";

import { fetchDirectory } from "./api";

const api = vi.hoisted(() => ({ getRequest: vi.fn() }));
vi.mock("@/shared/lib/api", () => api);

describe("fetchDirectory", () => {
  it("repeats each filter value as its own param", () => {
    void fetchDirectory({
      offset: 49,
      limit: 25,
      seed: "s1",
      query: "rust & go",
      interests: ["AI/ML", "Web"],
      paces: ["no_sleep"],
      teammates: [0, 2],
      roles: ["sponsor"],
      companies: ["Acme, Inc."],
      tab: "all",
    });

    const url = new URL(api.getRequest.mock.calls[0][0], "http://x");
    expect(url.pathname).toBe("/directory");
    expect(url.searchParams.get("offset")).toBe("49");
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("q")).toBe("rust & go");
    expect(url.searchParams.getAll("interest")).toEqual(["AI/ML", "Web"]);
    expect(url.searchParams.getAll("teammates")).toEqual(["0", "2"]);
    expect(url.searchParams.getAll("company")).toEqual(["Acme, Inc."]);
  });
});
