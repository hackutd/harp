import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { HardwareRequest } from "@/shared/lib/hardware";

import { RequestCard } from "./RequestCard";

function makeRequest(
  overrides: Partial<HardwareRequest> = {},
): HardwareRequest {
  return {
    id: "req-1",
    requester_id: "u1",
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
      },
    ],
    lines: [
      {
        item_id: "pi",
        name: "Raspberry Pi 5",
        consumable: false,
        requested: 2,
        approved: 1,
        checked_out: 0,
        returned: 0,
      },
    ],
    ...overrides,
  };
}

describe("RequestCard", () => {
  it("counts down a hold in a tile and labels the organizer's note", () => {
    const pickup = new Date(Date.now() + 30 * 60_000 - 1_000).toISOString();
    render(
      <RequestCard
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

  it("flips a hold to expired on its own once the window passes", () => {
    render(
      <RequestCard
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
    expect(
      screen.queryByRole("button", { name: /cancel request/i }),
    ).not.toBeInTheDocument();
  });

  it("shows a rejection's note once, under its label", () => {
    render(
      <RequestCard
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
      <RequestCard
        request={makeRequest()}
        cancelling={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText("Organizer note")).not.toBeInTheDocument();
  });
});
