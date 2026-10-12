import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { useAcceptanceTicketStore } from "@/shared/stores";
import type { Application } from "@/types";

import { ApplicationStatusCards } from "./ApplicationStatusCards";

function application(overrides: Partial<Application> = {}): Application {
  return {
    id: "1",
    user_id: "u1",
    status: "accepted",
    responses: {},
    application_schema: [],
    meal_group: null,
    resume_path: null,
    ai_score: null,
    verdict: null,
    classes: { human: null, ai: null, ai_edited: null, humanized: null },
    accept_votes: 0,
    reject_votes: 0,
    waitlist_votes: 0,
    reviews_assigned: 0,
    reviews_completed: 0,
    submitted_at: "2026-03-14T15:00:00Z",
    created_at: "2026-03-14T15:00:00Z",
    updated_at: "2026-03-14T15:00:00Z",
    rsvp_status: "pending",
    rsvp_responses: {},
    rsvp_submitted_at: null,
    travel_status: "pending",
    travel_yes_votes: 0,
    travel_no_votes: 0,
    travel_approved_amount_cents: null,
    travel_rsvp_status: "pending",
    travel_rsvp_responses: {},
    travel_rsvp_submitted_at: null,
    travel_receipt_paths: [],
    ...overrides,
  };
}

function renderCards(app: Application) {
  render(
    <MemoryRouter>
      <ApplicationStatusCards application={app} />
    </MemoryRouter>,
  );
}

describe("travel card", () => {
  it("shows a pending travel request once accepted", () => {
    renderCards(application());
    expect(screen.getByText("Travel under review")).toBeInTheDocument();
  });

  it.each(["submitted", "waitlisted", "rejected"] as const)(
    "stays hidden while the application is %s",
    (status) => {
      renderCards(application({ status }));
      expect(screen.queryByText(/^Travel/)).not.toBeInTheDocument();
    },
  );
});

describe("status card", () => {
  it("replays the acceptance ticket for an accepted hacker", () => {
    renderCards(
      application({ responses: { first_name: "Ada", last_name: "Lovelace" } }),
    );
    useAcceptanceTicketStore.getState().close();
    fireEvent.click(screen.getByRole("button", { name: "Replay animation" }));
    expect(useAcceptanceTicketStore.getState().ticket?.name).toBe(
      "Ada Lovelace",
    );
  });

  it("offers no replay before an acceptance", () => {
    renderCards(application({ status: "submitted" }));
    expect(
      screen.queryByRole("button", { name: "Replay animation" }),
    ).toBeNull();
  });
});
