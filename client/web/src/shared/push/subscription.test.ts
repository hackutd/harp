import { beforeEach, describe, expect, it, vi } from "vitest";

import { getVapidPublicKey } from "./api";

vi.mock("./api", () => ({
  getVapidPublicKey: vi.fn(),
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
}));

const getKey = vi.mocked(getVapidPublicKey);
const ok = { status: 200, data: { public_key: "key" } };
const coldStart = { status: 503, error: "starting" };

describe("loadVapidPublicKey", () => {
  beforeEach(() => {
    vi.resetModules();
    getKey.mockReset();
  });

  it("retries once when a cold server fails the first call", async () => {
    getKey.mockResolvedValueOnce(coldStart).mockResolvedValueOnce(ok);
    const { loadVapidPublicKey } = await import("./subscription");

    await expect(loadVapidPublicKey()).resolves.toBe("key");
    expect(getKey).toHaveBeenCalledTimes(2);
  });

  it("reuses a fetched key but forgets a failed one", async () => {
    getKey
      .mockResolvedValueOnce(coldStart)
      .mockResolvedValueOnce(coldStart)
      .mockResolvedValueOnce(ok);
    const { loadVapidPublicKey } = await import("./subscription");

    await expect(loadVapidPublicKey()).resolves.toBeNull();
    await expect(loadVapidPublicKey()).resolves.toBe("key");
    await expect(loadVapidPublicKey()).resolves.toBe("key");
    expect(getKey).toHaveBeenCalledTimes(3);
  });
});
