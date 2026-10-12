import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSponsorPortalStore } from "./store";
import type { ExistingUser, SavedSponsorAccess, SponsorAccess } from "./types";

const api = vi.hoisted(() => ({
  createSponsorAccess: vi.fn(),
  deleteSponsorAccess: vi.fn(),
  fetchApplicationFields: vi.fn(),
  fetchSponsorAccess: vi.fn(),
  fetchSponsorOptions: vi.fn(),
  fetchSponsorPortalSettings: vi.fn(),
  makeUserSponsor: vi.fn(),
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
    sponsor_tier: "Gold",
    onsite_interviews: false,
    created_at: "2026-10-01T15:00:00Z",
    updated_at: "2026-10-01T15:00:00Z",
    ...overrides,
  };
}

function makeUser(
  id: string,
  overrides: Partial<ExistingUser> = {},
): ExistingUser {
  return {
    id,
    email: `${id}@acme.com`,
    role: "hacker",
    first_name: null,
    last_name: null,
    ...overrides,
  };
}

/** The server's save response: the entry plus whoever it already matches. */
function saved(
  id: string,
  users: ExistingUser[] = [],
  count = users.length,
  overrides: Partial<SponsorAccess> = {},
): SavedSponsorAccess {
  return {
    ...makeAccess(id, overrides),
    existing_users: users,
    existing_user_count: count,
  };
}

const payload = {
  sponsor_id: "s1",
  domain: "acme.com",
  expires_at: "2026-12-01T05:59:59Z",
  onsite_interviews: false,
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
  it("adds a created entry without the accounts it matched", async () => {
    api.createSponsorAccess.mockResolvedValue({
      status: 201,
      data: saved("a1"),
    });
    expect(await useSponsorPortalStore.getState().createAccess(payload)).toBe(
      true,
    );
    const state = useSponsorPortalStore.getState();
    expect(state.access).toEqual([makeAccess("a1")]);
    expect(state.existingAccounts).toBeNull();
  });

  it("surfaces existing accounts the new entry already matches", async () => {
    const users = [makeUser("u1"), makeUser("u2", { role: "admin" })];
    api.createSponsorAccess.mockResolvedValue({
      status: 201,
      data: saved("a1", users, 25),
    });

    await useSponsorPortalStore.getState().createAccess(payload);

    expect(useSponsorPortalStore.getState().existingAccounts).toEqual({
      access: makeAccess("a1"),
      users,
      count: 25,
    });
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

  it("replaces an updated entry and surfaces its matches", async () => {
    useSponsorPortalStore.setState({ access: [makeAccess("a1")] });
    api.updateSponsorAccess.mockResolvedValue({
      status: 200,
      data: saved("a1", [makeUser("u1")], 1, { domain: "acme.io" }),
    });
    expect(
      await useSponsorPortalStore.getState().updateAccess("a1", payload),
    ).toBe(true);
    const state = useSponsorPortalStore.getState();
    expect(state.access[0].domain).toBe("acme.io");
    expect(state.access[0]).not.toHaveProperty("existing_users");
    expect(state.existingAccounts?.users.map((u) => u.id)).toEqual(["u1"]);
  });

  it("dismisses the existing accounts", () => {
    useSponsorPortalStore.setState({
      existingAccounts: { access: makeAccess("a1"), users: [], count: 1 },
    });
    useSponsorPortalStore.getState().dismissExistingAccounts();
    expect(useSponsorPortalStore.getState().existingAccounts).toBeNull();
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
    const saved = {
      consent_field: "share",
      visible_fields: ["major"],
      interest_field: "",
      interest_option: "",
    };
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
      await useSponsorPortalStore.getState().saveSettings({
        consent_field: "major",
        visible_fields: [],
        interest_field: "",
        interest_option: "",
      }),
    ).toBe(false);
    expect(useSponsorPortalStore.getState().settings).toBeNull();
  });
});

describe("makeSponsor", () => {
  const existing = {
    access: makeAccess("a1"),
    users: [makeUser("u1"), makeUser("u2")],
    count: 2,
  };

  it("marks the switched account a sponsor and clears the spinner", async () => {
    useSponsorPortalStore.setState({ existingAccounts: existing });
    let resolve: (value: unknown) => void = () => {};
    api.makeUserSponsor.mockReturnValue(new Promise((r) => (resolve = r)));

    const pending = useSponsorPortalStore.getState().makeSponsor("u1");
    expect(useSponsorPortalStore.getState().switchingUserId).toBe("u1");

    resolve({ status: 200, data: { user: { id: "u1", role: "sponsor" } } });
    expect(await pending).toBe(true);

    expect(api.makeUserSponsor).toHaveBeenCalledWith("u1");
    const state = useSponsorPortalStore.getState();
    expect(state.switchingUserId).toBeNull();
    expect(state.existingAccounts?.users.map((u) => u.role)).toEqual([
      "sponsor",
      "hacker",
    ]);
  });

  it("reports a refused switch and leaves the account as it was", async () => {
    useSponsorPortalStore.setState({ existingAccounts: existing });
    api.makeUserSponsor.mockResolvedValue({ status: 404, error: "gone" });

    expect(await useSponsorPortalStore.getState().makeSponsor("u1")).toBe(
      false,
    );

    expect(toast.error).toHaveBeenCalledWith("gone");
    const state = useSponsorPortalStore.getState();
    expect(state.switchingUserId).toBeNull();
    expect(state.existingAccounts?.users[0].role).toBe("hacker");
  });
});
