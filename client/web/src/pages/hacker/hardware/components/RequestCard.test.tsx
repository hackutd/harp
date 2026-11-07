import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { HardwareRequest } from "@/shared/lib/hardware";

import { RequestCard, RequestDetails } from "./RequestCard";

function makeRequest(
  overrides: Partial<HardwareRequest> = {},
): HardwareRequest {
  return {
    id: "req-1",
    requester_id: "u1",
    team_id: null,
    team_name: null,
    status: "pending",
    expired: false,
    responses: {},
    decided_at: null,
    pickup_by: null,
    decision_note: "",
    checked_out_at: null,
    returned_at: null,
    created_at: "2026-11-07T18:00:00Z",
    updated_at: "2026-11-07T18:00:00Z",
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
    ],
    lines: [
      {
        item_id: "pi",
        name: "Raspberry Pi 5",
        consumable: false,
        requires_team_licenses: false,
        requested: 2,
        approved: 1,
        checked_out: 0,
        returned: 0,
      },
    ],
    ...overrides,
  };
}

describe("RequestDetails", () => {
  it("counts down a hold in a tile and labels the organizer's note", () => {
    const pickup = new Date(Date.now() + 30 * 60_000 - 1_000).toISOString();
    render(
      <RequestDetails
        request={makeRequest({
          status: "approved",
          pickup_by: pickup,
          decision_note: "Grab a camera cable too.",
        })}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("30")).toBeInTheDocument();
    expect(screen.getByText("minutes left")).toBeInTheDocument();
    expect(screen.getByText("Organizer note")).toBeInTheDocument();
    expect(screen.getByText("Grab a camera cable too.")).toBeInTheDocument();
    expect(screen.getByText("× 1")).toBeInTheDocument();
  });

  it("flips a hold to expired on its own, and lets the team clear it", () => {
    render(
      <RequestDetails
        request={makeRequest({
          status: "approved",
          pickup_by: new Date(Date.now() - 1_000).toISOString(),
        })}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Hold expired")).toBeInTheDocument();
    expect(screen.queryByText("minutes left")).not.toBeInTheDocument();
    // A lapsed hold still counts toward the open-request cap.
    expect(
      screen.getByRole("button", { name: /cancel request/i }),
    ).toBeInTheDocument();
  });

  it("shows a rejection's note once, under its label", () => {
    render(
      <RequestDetails
        request={makeRequest({
          status: "rejected",
          decision_note: "We're out of Pis.",
        })}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getAllByText("We're out of Pis.")).toHaveLength(1);
    expect(screen.getByText("Organizer note")).toBeInTheDocument();
    expect(screen.getByText(/couldn't lend this one/)).toBeInTheDocument();
  });

  it("has no note block without a note", () => {
    render(
      <RequestDetails
        request={makeRequest()}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText("Organizer note")).not.toBeInTheDocument();
  });

  it("marks where a request is on its steps", () => {
    render(
      <RequestDetails
        request={makeRequest({ status: "checked_out" })}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuetext", "Checked out");
  });
});

describe("RequestCard", () => {
  it("sums a hold up in a line and opens its details", async () => {
    const onOpen = vi.fn();
    const pickup = new Date(Date.now() + 30 * 60_000 - 1_000).toISOString();
    const request = makeRequest({ status: "approved", pickup_by: pickup });
    render(<RequestCard request={request} onOpen={onOpen} />);
    expect(screen.getByText("Raspberry Pi 5")).toBeInTheDocument();
    expect(screen.getByText(/30 min left/)).toBeInTheDocument();
    // The details live in the sheet, not on the card.
    expect(screen.queryByText(/Team:/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button"));
    expect(onOpen).toHaveBeenCalledWith(request);
  });
});
