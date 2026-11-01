import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PrinterState } from "../types";
import { PrinterStrip } from "./PrinterStrip";

const printers: PrinterState[] = [
  { id: "p1", name: "Printer 1", status: "printing" },
  { id: "p2", name: "Printer 2", status: "printing" },
  { id: "p3", name: "Printer 3", status: "idle" },
  { id: "p4", name: "Printer 4", status: "offline" },
];

describe("PrinterStrip", () => {
  it("shows every printer with how it's doing, and marks the team's", () => {
    render(<PrinterStrip printers={printers} mine={new Set(["p2"])} />);

    expect(
      screen.getByRole("heading", { name: "2 printing · 1 free · 1 offline" }),
    ).toBeInTheDocument();
    const tiles = screen.getAllByRole("listitem");
    expect(tiles.map((t) => t.textContent)).toEqual([
      "Printer 1Printing",
      "Printer 2Yours, printing",
      "Printer 3Free",
      "Printer 4Offline",
    ]);
    // Statuses are badges: printing (the team's too) amber, free green.
    expect(within(tiles[1]).getByText("Yours")).toHaveClass(
      "bg-(--portal-orange)",
    );
    expect(within(tiles[2]).getByText("Free")).toHaveClass(
      "bg-(--badge-green)",
    );

    // The dark theme's white-line art: animated while printing, faded when off.
    const art = tiles.map((t) => t.querySelector("img")!);
    expect(art[0].getAttribute("src")).toContain("printing-dark.gif");
    expect(art[2].getAttribute("src")).toContain("idle-dark.webp");
    expect(art[3]).toHaveClass("grayscale");
  });

  it("says so before the desk has any printers", () => {
    render(<PrinterStrip printers={[]} mine={new Set()} />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText(/hasn't set up its printers/)).toBeInTheDocument();
  });
});
