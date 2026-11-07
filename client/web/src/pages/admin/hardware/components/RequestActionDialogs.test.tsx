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
        license_collected_at: null,
        license_returned_at: null,
      },
    ],
    lines: [
      {
        item_id: "arduino",
        name: "Arduino",
        consumable: false,
        requires_team_licenses: false,
        requested: 2,
        approved: 2,
        checked_out: 2,
        returned: 0,
      },
      {
        item_id: "wires",
        name: "Jumper wires",
        consumable: true,
        requires_team_licenses: false,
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

describe("RequestActionDialog checkout of team-license hardware", () => {
  const checkout = vi.fn();
  const quest = {
    id: "quest",
    name: "Meta Quest 3S",
    category: "VR",
    description: "",
    part_number: "",
    quantity: 2,
    consumable: false,
    hidden: false,
    requires_team_licenses: true,
    held: 1,
    out: 0,
    given: 0,
    missing: 0,
    available: 1,
    photo_url: "",
    created_at: "2026-11-06T19:00:00Z",
    updated_at: "2026-11-06T19:00:00Z",
  };

  function heldForTwo(): HardwareRequest {
    const r = request();
    return {
      ...r,
      status: "approved",
      checked_out_at: null,
      license_user_id: undefined,
      members: [
        r.members[0],
        { ...r.members[0], user_id: "u2", first_name: "Ben", email: "b@x.io" },
      ],
      lines: [
        {
          ...r.lines[0],
          item_id: "quest",
          name: "Meta Quest 3S",
          requires_team_licenses: true,
          requested: 1,
          approved: 1,
          checked_out: 0,
        },
      ],
    };
  }

  beforeEach(() => {
    useHardwareStore.setState(useHardwareStore.getInitialState(), true);
    useHardwareStore.setState({ checkout, items: [quest] });
    checkout.mockResolvedValue("done");
  });

  it("waits for every teammate's license, then sends them all", async () => {
    const user = userEvent.setup();
    render(
      <RequestActionDialog
        action="checkout"
        request={heldForTwo()}
        onClose={vi.fn()}
      />,
    );
    const submit = screen.getByRole("button", { name: "Check out" });

    expect(screen.queryByText("Driver's license collected")).toBeNull();
    await user.click(
      screen.getByRole("checkbox", { name: "Ava Nguyen's license collected" }),
    );
    expect(submit).toBeDisabled();

    await user.click(
      screen.getByRole("checkbox", { name: "Ben Nguyen's license collected" }),
    );
    await user.type(
      screen.getByRole("textbox", {
        name: "Bin or slot for Ben Nguyen's license",
      }),
      "C2",
    );
    await user.click(submit);

    expect(checkout).toHaveBeenCalledWith("r1", {
      items: [{ item_id: "quest", quantity: 1 }],
      team_licenses: [
        { user_id: "u1", slot: "" },
        { user_id: "u2", slot: "C2" },
      ],
      notes: "",
    });
  });
});
