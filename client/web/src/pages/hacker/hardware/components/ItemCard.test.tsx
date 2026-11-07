import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { HardwareItem } from "@/shared/lib/hardware";

import { ItemCard } from "./ItemCard";

function makeItem(overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id: "pi",
    name: "Raspberry Pi 5",
    category: "Single-board computers",
    description: "4GB, for CV and local servers",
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

describe("ItemCard", () => {
  it("adds one with a tap", async () => {
    const onChange = vi.fn();
    const item = makeItem();
    render(
      <ItemCard
        item={item}
        quantity={0}
        canRequest
        onChange={onChange}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText("5 available")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(onChange).toHaveBeenCalledWith(item, 1);
  });

  it("can't step past what's left", async () => {
    const onChange = vi.fn();
    render(
      <ItemCard
        item={makeItem({ available: 2 })}
        quantity={2}
        canRequest
        onChange={onChange}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText("Only 2 left")).toBeInTheDocument();
    expect(screen.getByText("2 in cart")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "One more Raspberry Pi 5" }),
    ).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "One fewer Raspberry Pi 5" }),
    );
    expect(onChange).toHaveBeenCalledWith(expect.anything(), 1);
  });

  it("is browse-only before requests open, and marks sold-out items", () => {
    render(
      <ItemCard
        item={makeItem({ available: 0, consumable: true })}
        quantity={0}
        canRequest={false}
        onChange={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText("Out")).toBeInTheDocument();
    // Nothing hints that a hacker can keep it, consumable or not.
    expect(screen.queryByText(/Yours to keep/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add to cart" }),
    ).not.toBeInTheDocument();
  });

  it("opens the item's details from the card", async () => {
    const onOpen = vi.fn();
    const item = makeItem();
    render(
      <ItemCard
        item={item}
        quantity={0}
        canRequest
        onChange={vi.fn()}
        onOpen={onOpen}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Raspberry Pi 5, details" }),
    );
    expect(onOpen).toHaveBeenCalledWith(item);
  });
});
