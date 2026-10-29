import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HardwareItem } from "@/shared/lib/hardware";

import { CartSheet } from "./CartSheet";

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

function renderCart(props: Partial<Parameters<typeof CartSheet>[0]> = {}) {
  const handlers = {
    onChange: vi.fn(),
    onClear: vi.fn(),
    onRequest: vi.fn(),
  };
  render(
    <CartSheet
      open
      onOpenChange={vi.fn()}
      blockedReason={null}
      items={[makeItem(), makeItem({ id: "uno", name: "Arduino Uno R4" })]}
      cart={{ pi: 2 }}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe("CartSheet", () => {
  it("lists only what's in the cart and sends it on", async () => {
    const { onRequest } = renderCart();
    expect(screen.getByText("Raspberry Pi 5")).toBeInTheDocument();
    expect(screen.queryByText("Arduino Uno R4")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Request 2 items" }),
    );
    expect(onRequest).toHaveBeenCalled();
  });

  it("asks before clearing, and keeps the cart on cancel", async () => {
    const { onClear } = renderCart();
    await userEvent.click(screen.getByRole("button", { name: "Clear cart" }));
    expect(screen.getByText("Clear your cart?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep them" }));
    expect(onClear).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Clear cart" }));
    const confirm = screen
      .getAllByRole("button", { name: "Clear cart" })
      .at(-1)!;
    await userEvent.click(confirm);
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("shows an empty cart without a clear button", () => {
    renderCart({ cart: {} });
    expect(screen.getByText(/Nothing here yet/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear cart" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request hardware" }),
    ).toBeDisabled();
  });
});
