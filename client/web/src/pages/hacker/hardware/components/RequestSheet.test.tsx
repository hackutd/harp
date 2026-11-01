import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HardwareItem } from "@/shared/lib/hardware";

import { RequestSheet } from "./RequestSheet";

function makeItem(overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id: "pi",
    name: "Raspberry Pi 5",
    category: "Single-board computers",
    description: "",
    part_number: "",
    quantity: 5,
    consumable: false,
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

function renderSheet(props: Partial<Parameters<typeof RequestSheet>[0]> = {}) {
  const onCartChange = vi.fn();
  render(
    <RequestSheet
      open
      onOpenChange={vi.fn()}
      items={[makeItem(), makeItem({ id: "uno", name: "Arduino Uno R4" })]}
      cart={{ pi: 2 }}
      onCartChange={onCartChange}
      blockedReason={null}
      schema={[]}
      maxTeamSize={4}
      maxOpenRequests={3}
      userEmail="me@test.com"
      suggestedTeam={[]}
      onSubmitted={vi.fn()}
      {...props}
    />,
  );
  return { onCartChange };
}

beforeEach(() => {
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

  it("fills in the last team in one tap", async () => {
    renderSheet({ suggestedTeam: ["bo@test.com", "cy@test.com"] });
    await userEvent.click(
      screen.getByRole("button", { name: /Same team as last time/ }),
    );
    expect(screen.getByText("bo@test.com")).toBeInTheDocument();
    expect(screen.getByText("cy@test.com")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Same team as last time/ }),
    ).not.toBeInTheDocument();
  });
});
