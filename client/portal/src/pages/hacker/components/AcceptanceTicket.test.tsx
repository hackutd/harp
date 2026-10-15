import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAcceptanceTicketStore } from "@/shared/stores";

import { AcceptanceTicketDialog } from "./AcceptanceTicket";

const fetchHackathonConfig = vi.hoisted(() => vi.fn());
vi.mock("../dashboard/api", () => ({ fetchHackathonConfig }));

function CurrentPath() {
  return <span data-testid="path">{useLocation().pathname}</span>;
}

function renderTicket(walkIn?: boolean) {
  useAcceptanceTicketStore.getState().play({
    name: "Ada Lovelace",
    code: "3F9A2C",
    walkIn,
  });

  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <AcceptanceTicketDialog />
      <CurrentPath />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fetchHackathonConfig.mockResolvedValue({ status: 500 });
  useAcceptanceTicketStore.setState({
    ...useAcceptanceTicketStore.getInitialState(),
    ticket: null,
  });
});

describe("AcceptanceTicketDialog", () => {
  it("opens Scan for promoted walk-ins", async () => {
    const user = userEvent.setup();
    renderTicket(true);

    await user.click(screen.getByRole("button", { name: "Open my QR code" }));

    expect(screen.getByTestId("path")).toHaveTextContent("/app/scan");
    expect(useAcceptanceTicketStore.getState().ticket).toBeNull();
  });

  it("keeps the RSVP CTA for regular accepted tickets", async () => {
    const user = userEvent.setup();
    renderTicket();

    await user.click(screen.getByRole("button", { name: "RSVP to confirm" }));

    expect(screen.getByTestId("path")).toHaveTextContent("/app/rsvp");
    expect(useAcceptanceTicketStore.getState().ticket).toBeNull();
  });
});
