import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSponsorPortalStore } from "./store";
import type { SponsorAccess } from "./types";

const api = vi.hoisted(() => ({
  createSponsorAccess: vi.fn(),
  deleteSponsorAccess: vi.fn(),
  fetchApplicationFields: vi.fn(),
  fetchSponsorAccess: vi.fn(),
  fetchSponsorOptions: vi.fn(),
  fetchSponsorPortalSettings: vi.fn(),
  saveSponsorPortalSettings: vi.fn(),
  updateSponsorAccess: vi.fn(),
}));
vi.mock("./api", () => api);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function makeAccess(
  id: string,
  overrides: Partial<SponsorAccess> = {},
): SponsorAccess {
  return {
    id,
    sponsor_id: "s1",
    sponsor_name: "Acme",
    email: null,
    domain: "acme.com",
    expires_at: "2026-12-01T05:59:59Z",
    created_at: "2026-10-01T15:00:00Z",
    updated_at: "2026-10-01T15:00:00Z",
    ...overrides,
  };
}

const payload = {
  sponsor_id: "s1",
  domain: "acme.com",
  expires_at: "2026-12-01T05:59:59Z",
};

beforeEach(() => {
  useSponsorPortalStore.setState(useSponsorPortalStore.getInitialState(), true);
});

describe("fetch", () => {
  it("loads access, settings, fields and sponsors together", async () => {
    api.fetchSponsorAccess.mockResolvedValue({
      status: 200,
      data: { access: [makeAccess("a1")] },
    });
    api.fetchSponsorPortalSettings.mockResolvedValue({
      status: 200,
      data: { consent_field: "share", visible_fields: ["major"] },
    });
    api.fetchApplicationFields.mockResolvedValue({
      status: 200,
      data: { fields: [] },
    });
    api.fetchSponsorOptions.mockResolvedValue({
      status: 200,
      data: { sponsors: [{ id: "s1", name: "Acme" }] },
    });

    await useSponsorPortalStore.getState().fetch();

    const state = useSponsorPortalStore.getState();
    expect(state.access).toHaveLength(1);
    expect(state.settings?.consent_field).toBe("share");
    expect(state.sponsors).toEqual([{ id: "s1", name: "Acme" }]);
    expect(state.loading).toBe(false);
  });

  it("reports a failed request and still finishes loading", async () => {
    api.fetchSponsorAccess.mockResolvedValue({ status: 500, error: "db down" });
    api.fetchSponsorPortalSettings.mockResolvedValue({
      status: 200,
      data: { consent_field: "", visible_fields: [] },
    });
    api.fetchApplicationFields.mockResolvedValue({
      status: 200,
      data: { fields: [] },
    });
    api.fetchSponsorOptions.mockResolvedValue({
      status: 200,
      data: { sponsors: [] },
    });

    await useSponsorPortalStore.getState().fetch();

    expect(toast.error).toHaveBeenCalledWith("db down");
    expect(useSponsorPortalStore.getState().loading).toBe(false);
  });
});

describe("access", () => {
  it("adds a created entry", async () => {
    api.createSponsorAccess.mockResolvedValue({
      status: 201,
      data: makeAccess("a1"),
    });
    expect(await useSponsorPortalStore.getState().createAccess(payload)).toBe(
      true,
    );
    expect(useSponsorPortalStore.getState().access.map((a) => a.id)).toEqual([
      "a1",
    ]);
  });

  it("shows the conflict and keeps the list on a duplicate", async () => {
    api.createSponsorAccess.mockResolvedValue({
      status: 409,
      error: "already has access",
    });
    expect(await useSponsorPortalStore.getState().createAccess(payload)).toBe(
      false,
    );
    expect(useSponsorPortalStore.getState().access).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith("already has access");
  });

  it("replaces an updated entry", async () => {
    useSponsorPortalStore.setState({ access: [makeAccess("a1")] });
    api.updateSponsorAccess.mockResolvedValue({
      status: 200,
      data: makeAccess("a1", { domain: "acme.io" }),
    });
    expect(
      await useSponsorPortalStore.getState().updateAccess("a1", payload),
    ).toBe(true);
    expect(useSponsorPortalStore.getState().access[0].domain).toBe("acme.io");
  });

  it("removes a deleted entry", async () => {
    useSponsorPortalStore.setState({
      access: [makeAccess("a1"), makeAccess("a2")],
    });
    api.deleteSponsorAccess.mockResolvedValue({ status: 204 });
    expect(await useSponsorPortalStore.getState().deleteAccess("a1")).toBe(
      true,
    );
    expect(useSponsorPortalStore.getState().access.map((a) => a.id)).toEqual([
      "a2",
    ]);
  });
});

describe("saveSettings", () => {
  it("stores what the server saved", async () => {
    const saved = { consent_field: "share", visible_fields: ["major"] };
    api.saveSponsorPortalSettings.mockResolvedValue({
      status: 200,
      data: saved,
    });
    expect(await useSponsorPortalStore.getState().saveSettings(saved)).toBe(
      true,
    );
    expect(useSponsorPortalStore.getState().settings).toEqual(saved);
  });

  it("keeps the old settings when the server refuses", async () => {
    api.saveSponsorPortalSettings.mockResolvedValue({
      status: 400,
      error: "not a checkbox",
    });
    expect(
      await useSponsorPortalStore
        .getState()
        .saveSettings({ consent_field: "major", visible_fields: [] }),
    ).toBe(false);
    expect(useSponsorPortalStore.getState().settings).toBeNull();
  });
});
