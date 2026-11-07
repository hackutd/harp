import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";

import { MAX_PHOTO_BYTES } from "./constants";
import { useHardwareStore } from "./store";
import type { HardwareRequestList } from "./types";

const api = vi.hoisted(() => ({
  fetchHardwareItems: vi.fn(),
  fetchHardwareRequests: vi.fn(),
  createHardwareItem: vi.fn(),
  updateHardwareItem: vi.fn(),
  deleteHardwareItem: vi.fn(),
  uploadHardwarePhoto: vi.fn(),
  deleteHardwarePhoto: vi.fn(),
  approveHardwareRequest: vi.fn(),
  rejectHardwareRequest: vi.fn(),
  checkoutHardwareRequest: vi.fn(),
  returnHardwareRequest: vi.fn(),
  setHardwareRequestsOpen: vi.fn(),
}));
vi.mock("./api", () => api);

// jsdom has no canvas, so the real downscale/re-encode step cannot run here.
const logo = vi.hoisted(() => ({ prepareLogoForUpload: vi.fn() }));
vi.mock("@/shared/lib/logo-image", () => logo);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function item(id: string, overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id,
    name: `Item ${id}`,
    category: "Tools",
    description: "",
    part_number: "",
    quantity: 3,
    consumable: false,
    requires_team_licenses: false,
    hidden: false,
    held: 0,
    out: 0,
    given: 0,
    missing: 0,
    available: 3,
    photo_url: "",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

function request(id: string): HardwareRequest {
  return {
    id,
    requester_id: "u1",
    team_id: null,
    team_name: null,
    status: "pending",
    expired: false,
    responses: {},
    decided_at: null,
    pickup_by: null,
    decision_note: "",
    checked_out_at: null,
    returned_at: null,
    created_at: "",
    updated_at: "",
    members: [],
    lines: [],
  };
}

function list(
  ids: string[],
  open = true,
): { status: number; data: HardwareRequestList } {
  return {
    status: 200,
    data: {
      requests: ids.map(request),
      counts: { pending: ids.length, held: 0, expired: 0, out: 0, closed: 0 },
      schema: [],
      requests_open: open,
    },
  };
}

beforeEach(() => {
  useHardwareStore.setState(useHardwareStore.getInitialState(), true);
});

describe("fetchRequests", () => {
  it("loads the tab and selects the first request", async () => {
    api.fetchHardwareRequests.mockResolvedValue(list(["a", "b"]));
    await useHardwareStore.getState().fetchRequests();

    const s = useHardwareStore.getState();
    expect(api.fetchHardwareRequests).toHaveBeenCalledWith(
      "pending",
      "",
      undefined,
    );
    expect(s.requests.map((r) => r.id)).toEqual(["a", "b"]);
    expect(s.selectedId).toBe("a");
    expect(s.requestsOpen).toBe(true);
  });

  it("keeps the selection while the request is still listed", async () => {
    useHardwareStore.setState({ selectedId: "b" });
    api.fetchHardwareRequests.mockResolvedValue(list(["a", "b"]));
    await useHardwareStore.getState().fetchRequests(undefined, true);
    expect(useHardwareStore.getState().selectedId).toBe("b");
  });

  it("drops a response for a tab the desk has since left", async () => {
    let resolve!: (v: unknown) => void;
    api.fetchHardwareRequests.mockReturnValueOnce(
      new Promise((r) => (resolve = r)),
    );
    const pending = useHardwareStore.getState().fetchRequests();
    useHardwareStore.setState({ filter: "out" });
    resolve(list(["stale"]));
    await pending;
    expect(useHardwareStore.getState().requests).toEqual([]);
  });

  it("ignores an aborted load", async () => {
    const controller = new AbortController();
    api.fetchHardwareRequests.mockImplementation(async () => {
      controller.abort();
      return list(["a"]);
    });
    await useHardwareStore.getState().fetchRequests(controller.signal);
    expect(useHardwareStore.getState().requests).toEqual([]);
  });

  it("shows an error unless the refresh was a quiet poll", async () => {
    api.fetchHardwareRequests.mockResolvedValue({ status: 500, error: "boom" });
    await useHardwareStore.getState().fetchRequests(undefined, true);
    expect(toast.error).not.toHaveBeenCalled();
    await useHardwareStore.getState().fetchRequests();
    expect(toast.error).toHaveBeenCalledWith("boom");
  });
});

describe("request actions", () => {
  beforeEach(() => {
    api.fetchHardwareRequests.mockResolvedValue(list([]));
    api.fetchHardwareItems.mockResolvedValue({
      status: 200,
      data: { items: [] },
    });
  });

  it("refreshes the queue and stock after an approval", async () => {
    api.approveHardwareRequest.mockResolvedValue({
      status: 200,
      data: { request: request("a") },
    });
    const ok = await useHardwareStore
      .getState()
      .approve("a", [{ item_id: "pi", quantity: 1 }], "");

    expect(ok).toBe("done");
    expect(api.fetchHardwareRequests).toHaveBeenCalled();
    expect(api.fetchHardwareItems).toHaveBeenCalled();
    expect(useHardwareStore.getState().saving).toBe(false);
  });

  it("reports a conflict and reloads the queue and stock", async () => {
    api.rejectHardwareRequest.mockResolvedValue({
      status: 409,
      error: "this request has already moved on",
    });
    const result = await useHardwareStore.getState().reject("a", "");

    expect(result).toBe("moved");
    expect(toast.error).toHaveBeenCalledWith(
      "this request has already moved on",
    );
    expect(api.fetchHardwareRequests).toHaveBeenCalled();
    expect(api.fetchHardwareItems).toHaveBeenCalled();
  });

  it("keeps the dialog open when only the stock moved", async () => {
    useHardwareStore.setState({ requests: [request("a")] });
    api.approveHardwareRequest.mockResolvedValue({
      status: 409,
      error: "only 0 Raspberry Pi 5 left",
    });
    api.fetchHardwareRequests.mockResolvedValue(list(["a"]));
    const result = await useHardwareStore
      .getState()
      .approve("a", [{ item_id: "pi", quantity: 1 }], "");

    expect(result).toBe("failed");
    expect(api.fetchHardwareItems).toHaveBeenCalled();
  });

  it("closes the dialog when the request itself moved on", async () => {
    useHardwareStore.setState({ requests: [request("a")] });
    api.approveHardwareRequest.mockResolvedValue({
      status: 409,
      error: "this request has already moved on",
    });
    api.fetchHardwareRequests.mockResolvedValue({
      ...list(["a"]),
      data: {
        ...list(["a"]).data,
        requests: [{ ...request("a"), updated_at: "2026-11-07T20:00:00Z" }],
      },
    });
    const result = await useHardwareStore
      .getState()
      .approve("a", [{ item_id: "pi", quantity: 1 }], "");

    expect(result).toBe("moved");
  });
});

describe("inventory", () => {
  it("adds a created item", async () => {
    api.createHardwareItem.mockResolvedValue({
      status: 201,
      data: { item: item("new") },
    });
    const id = await useHardwareStore.getState().saveItem(null, {
      name: "Multimeter",
      category: "Tools",
      description: "",
      part_number: "",
      quantity: 3,
      consumable: false,
      requires_team_licenses: false,
      hidden: false,
    });
    expect(id).toBe("new");
    expect(useHardwareStore.getState().items.map((i) => i.id)).toEqual(["new"]);
  });

  it("keeps an item the server refused to delete", async () => {
    useHardwareStore.setState({ items: [item("pi")] });
    api.deleteHardwareItem.mockResolvedValue({
      status: 409,
      error: "this item has been requested, so it can only be hidden",
    });
    expect(await useHardwareStore.getState().deleteItem("pi")).toBe(false);
    expect(useHardwareStore.getState().items).toHaveLength(1);
  });

  it("refuses a photo still too large after compressing", async () => {
    logo.prepareLogoForUpload.mockResolvedValue({
      base64: "x",
      contentType: "image/webp",
      byteLength: MAX_PHOTO_BYTES + 1,
    });
    const ok = await useHardwareStore
      .getState()
      .uploadPhoto("pi", new File(["x"], "pi.png", { type: "image/png" }));
    expect(ok).toBe(false);
    expect(api.uploadHardwarePhoto).not.toHaveBeenCalled();
  });
});
