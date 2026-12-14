import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getRequest: vi.fn(), postRequest: vi.fn() }));
vi.mock("@/shared/lib/api", () => api);

import { demoLogin, fetchDemoConfig, resetDemoConfigCache } from "./api";

describe("fetchDemoConfig", () => {
  beforeEach(() => resetDemoConfigCache());

  it("asks the server once and reuses the answer", async () => {
    api.getRequest.mockResolvedValue({
      status: 200,
      data: { enabled: true, reset_hours: 24 },
    });

    await expect(fetchDemoConfig()).resolves.toEqual({
      enabled: true,
      reset_hours: 24,
    });
    await fetchDemoConfig();
    expect(api.getRequest).toHaveBeenCalledTimes(1);
  });

  it("treats a failed request as not the demo and asks again", async () => {
    api.getRequest.mockResolvedValueOnce({ status: 500, error: "boom" });
    await expect(fetchDemoConfig()).resolves.toEqual({
      enabled: false,
      reset_hours: 0,
    });

    api.getRequest.mockResolvedValueOnce({
      status: 200,
      data: { enabled: true, reset_hours: 6 },
    });
    await expect(fetchDemoConfig()).resolves.toEqual({
      enabled: true,
      reset_hours: 6,
    });
  });
});

describe("demoLogin", () => {
  it("posts the chosen role", async () => {
    api.postRequest.mockResolvedValue({ status: 200 });
    await demoLogin("super_admin");
    expect(api.postRequest).toHaveBeenCalledWith(
      "/demo/login",
      { role: "super_admin" },
      "demo login",
    );
  });
});
