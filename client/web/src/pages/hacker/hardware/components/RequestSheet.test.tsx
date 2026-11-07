import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HardwareItem } from "@/shared/lib/hardware";

import { RequestSheet } from "./RequestSheet";

const api = vi.hoisted(() => ({ fetchMyTeam: vi.fn() }));
vi.mock("../../team/api", () => api);

function makeItem(overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id: "pi",
    name: "Raspberry Pi 5",
    category: "Single-board computers",
    description: "",
    part_number: "",
    quantity: 5,
    consumable: false,
    requires_team_licenses: false,
    hidden: false,
    held: 0,
    out: 0,
    given: 0,
    missing: 0,
    available: 5,
    photo_url: "",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

const TEAM = {
  team: {
    id: "team-1",
    name: "Byte Me",
    photo_url: null,
    members: [
      {
        user_id: "u1",
        email: "ada@test.com",
        first_name: "Ada",
        last_name: null,
        checked_in: true,
        license_collected_at: null,
        license_returned_at: null,
      },
      {
        user_id: "u2",
        email: "bo@test.com",
        first_name: "Bo",
        last_name: null,
        checked_in: false,
        license_collected_at: null,
        license_returned_at: null,
      },
    ],
    invites: [],
    created_at: "",
  },
  invites: [],
  max_team_size: 4,
};

function renderSheet(props: Partial<Parameters<typeof RequestSheet>[0]> = {}) {
  const onCartChange = vi.fn();
  render(
    <MemoryRouter>
      <RequestSheet
        open
        onOpenChange={vi.fn()}
        items={[makeItem(), makeItem({ id: "uno", name: "Arduino Uno R4" })]}
        cart={{ pi: 2 }}
        onCartChange={onCartChange}
        blockedReason={null}
        schema={[]}
        maxOpenRequests={3}
        onSubmitted={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );
  return { onCartChange };
}

beforeEach(() => {
  api.fetchMyTeam.mockResolvedValue({ status: 200, data: TEAM });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe("RequestSheet", () => {
  it("lists only what's in the cart", () => {
    renderSheet();
    expect(screen.getByText("Raspberry Pi 5")).toBeInTheDocument();
    expect(screen.queryByText("Arduino Uno R4")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request 2 items" }),
    ).toBeEnabled();
  });

  it("won't send an empty request", () => {
    renderSheet({ cart: {} });
    expect(screen.getByText(/Nothing picked yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send request" })).toBeDisabled();
  });

  it("says why it can't send, and won't", () => {
    renderSheet({
      blockedReason: "You're on 3 requests waiting on the desk.",
    });
    expect(
      screen.getByText("You're on 3 requests waiting on the desk."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request 2 items" }),
    ).toBeDisabled();
  });

  it("goes out for the hacker's team", async () => {
    renderSheet();
    expect(await screen.findByText("Byte Me")).toBeInTheDocument();
    expect(screen.getByText("Ada, Bo")).toBeInTheDocument();
  });
});
