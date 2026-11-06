import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HardwareRequest } from "@/shared/lib/hardware";

import { useHardwareStore } from "../store";
import { RequestActionDialog } from "./RequestActionDialogs";

function request(): HardwareRequest {
  return {
    id: "r1",
    requester_id: "u1",
    team_id: null,
    team_name: null,
    status: "checked_out",
    expired: false,
    responses: {},
    decided_at: "2026-11-06T20:00:00Z",
    pickup_by: "2026-11-06T21:00:00Z",
    decision_note: "",
    checked_out_at: "2026-11-06T20:30:00Z",
    license_user_id: "u1",
    license_slot: "B3",
    returned_at: null,
    created_at: "2026-11-06T19:00:00Z",
    updated_at: "2026-11-06T20:30:00Z",
    members: [
      {
        user_id: "u1",
        email: "ava@example.com",
        first_name: "Ava",
        last_name: "Nguyen",
        checked_in: true,
      },
    ],
    lines: [
      {
        item_id: "arduino",
        name: "Arduino",
        consumable: false,
        requested: 2,
        approved: 2,
        checked_out: 2,
        returned: 0,
      },
      {
        item_id: "wires",
        name: "Jumper wires",
        consumable: true,
        requested: 1,
        approved: 1,
        checked_out: 1,
        returned: 0,
      },
    ],
  };
}

describe("RequestActionDialog return form", () => {
  const returnItems = vi.fn();

  beforeEach(() => {
    useHardwareStore.setState(useHardwareStore.getInitialState(), true);
    useHardwareStore.setState({ returnItems });
    returnItems.mockResolvedValue("done");
  });

  function renderReturn() {
    render(
      <RequestActionDialog
        action="return"
        request={request()}
        onClose={vi.fn()}
      />,
    );
    return {
      close: () => screen.getByRole("checkbox", { name: "Close the request" }),
      quantity: () =>
        screen.getByRole("spinbutton", { name: "Arduino quantity" }),
    };
  }

  it("closes by default when everything comes back", async () => {
    const user = userEvent.setup();
    const { close } = renderReturn();

    expect(close()).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Return and close" }));

    expect(returnItems).toHaveBeenCalledWith("r1", {
      items: [{ item_id: "arduino", quantity: 2 }],
      license_returned: true,
      close: true,
      notes: "",
    });
  });

  it("stays open when units are still out", async () => {
    const user = userEvent.setup();
    const { close, quantity } = renderReturn();

    await user.clear(quantity());
    await user.type(quantity(), "1");

    expect(close()).not.toBeChecked();
    expect(screen.queryByText(/counts it as missing/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Record return" }));

    expect(returnItems).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ close: false }),
    );
  });

  it("closes a partial return only when ticked by hand", async () => {
    const user = userEvent.setup();
    const { close, quantity } = renderReturn();

    await user.clear(quantity());
    await user.type(quantity(), "1");
    await user.click(close());

    expect(close()).toBeChecked();
    expect(
      screen.getByText(/1 unit isn't back\. Closing now counts it as missing/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Return and close" }));

    expect(returnItems).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ close: true }),
    );
  });

  it("keeps a hand untick when everything comes back", async () => {
    const user = userEvent.setup();
    const { close, quantity } = renderReturn();

    await user.click(close());
    await user.clear(quantity());
    await user.type(quantity(), "2");

    expect(close()).not.toBeChecked();
  });
});
