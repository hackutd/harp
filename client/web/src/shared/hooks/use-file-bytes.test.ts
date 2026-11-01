import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useFileBytes } from "./use-file-bytes";

const api = vi.hoisted(() => ({ getBuffer: vi.fn() }));
vi.mock("@/shared/lib/api", () => api);

describe("useFileBytes", () => {
  it("loads the bytes behind an endpoint", async () => {
    const bytes = new ArrayBuffer(8);
    api.getBuffer.mockResolvedValue({ status: 200, data: bytes });

    const { result } = renderHook(() => useFileBytes("/prints/a/file?v=1"));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.data).toBe(bytes));
    expect(api.getBuffer).toHaveBeenCalledWith(
      "/prints/a/file?v=1",
      expect.any(AbortSignal),
    );
  });

  it("fetches nothing without an endpoint", () => {
    const { result } = renderHook(() => useFileBytes(null));
    expect(result.current).toBeNull();
    expect(api.getBuffer).not.toHaveBeenCalled();
  });

  it("reports a failed load", async () => {
    api.getBuffer.mockResolvedValue({ status: 404, error: "gone" });
    const { result } = renderHook(() => useFileBytes("/prints/a/file?v=1"));
    await waitFor(() => expect(result.current?.error).toBe("gone"));
    expect(result.current?.data).toBeNull();
  });

  it("drops the old file when a new version is asked for", async () => {
    const first = new ArrayBuffer(1);
    api.getBuffer.mockResolvedValueOnce({ status: 200, data: first });
    let resolveSecond!: (v: unknown) => void;
    api.getBuffer.mockReturnValueOnce(new Promise((r) => (resolveSecond = r)));

    const { result, rerender } = renderHook(({ url }) => useFileBytes(url), {
      initialProps: { url: "/prints/a/file?v=1" },
    });
    await waitFor(() => expect(result.current?.data).toBe(first));

    rerender({ url: "/prints/a/file?v=2" });
    expect(result.current).toBeNull();
    const second = new ArrayBuffer(2);
    resolveSecond({ status: 200, data: second });
    await waitFor(() => expect(result.current?.data).toBe(second));
  });
});
