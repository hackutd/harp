import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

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

function CurrentPath() {
  return <span data-testid="current-path">{useLocation().pathname}</span>;
}

function renderCards(
  app: Application,
  onRefreshWalkInQueue?: () => Promise<void>,
) {
  render(
    <MemoryRouter initialEntries={["/app"]}>
      <Routes>
        <Route
          path="/app"
          element={
            <>
              <ApplicationStatusCards
                application={app}
                onRefreshWalkInQueue={onRefreshWalkInQueue}
              />
              <CurrentPath />
            </>
          }
        />
        <Route
          path="/app/application"
          element={
            <>
              <p>Application page</p>
              <CurrentPath />
            </>
          }
        />
      </Routes>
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

  // A withdrawn hacker may already have sent travel details; the spot is gone,
  // so the card must not promise a reimbursement follow-up.
  it.each([
    ["declined", "pending", "you declined your spot"],
    ["forfeited", "pending", "your RSVP expired"],
    ["withdrawn", "confirmed", "you withdrew your RSVP"],
  ] as const)(
    "says there is nothing to reimburse once the RSVP is %s",
    (rsvp_status, travel_rsvp_status, reason) => {
      renderCards(
        application({
          rsvp_status,
          travel_status: "approved",
          travel_rsvp_status,
        }),
      );
      expect(
        screen.getByText(
          `Your travel reimbursement was approved, but ${reason}, so there's nothing left to reimburse. If this was a mistake, reach out to the organizing team.`,
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Travel details submitted"),
      ).not.toBeInTheDocument();
    },
  );
});

describe("rsvp card", () => {
  it.each([
    ["declined", "Spot declined"],
    ["forfeited", "RSVP expired"],
    ["withdrawn", "RSVP withdrawn"],
  ] as const)(
    "shows a final %s spot with no way to RSVP",
    (rsvp_status, pill) => {
      renderCards(application({ rsvp_status, travel_status: "not_requested" }));

      expect(screen.getByText(pill)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "RSVP to claim your spot" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Spot claimed")).not.toBeInTheDocument();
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

  it.each(["pending", "confirmed", "declined"] as const)(
    "shows check-in instead of the %s RSVP card for a promoted walk-in",
    (rsvp_status) => {
      renderCards(application({ promoted_walk_in: true, rsvp_status }));

      expect(screen.getByText("Head to check-in")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Show the QR code on your Scan tab at the check-in desk.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Open my QR code" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "RSVP to claim your spot" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Spot claimed")).not.toBeInTheDocument();
      expect(screen.queryByText("Spot declined")).not.toBeInTheDocument();
    },
  );

  it("keeps the RSVP button for a regular accepted hacker", () => {
    renderCards(application());

    expect(
      screen.getByRole("button", { name: "RSVP to claim your spot" }),
    ).toBeInTheDocument();
  });

  it.each([false, true])(
    "shows Checked in and drops the RSVP and check-in prompts (promoted walk-in: %s)",
    (promoted_walk_in) => {
      renderCards(
        application({
          checked_in: true,
          promoted_walk_in,
          rsvp_status: "confirmed",
          meal_group: "B",
        }),
      );

      expect(screen.getByText("Checked in")).toBeInTheDocument();
      expect(screen.queryByText("Accepted")).not.toBeInTheDocument();
      expect(
        screen.getByText(/Your meal group is B\./, { exact: false }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Spot claimed")).not.toBeInTheDocument();
      expect(screen.queryByText("Head to check-in")).not.toBeInTheDocument();
    },
  );

  it("shows a queued walk-in badge and live queue position", () => {
    renderCards(
      application({
        status: "waitlisted",
        walk_in_queue: { position: 2, length: 5 },
      }),
    );

    expect(screen.getByText("Walk-in")).toBeInTheDocument();
    expect(screen.getByText("Walk-in queue")).toBeInTheDocument();
    expect(screen.getByText("#2")).toBeInTheDocument();
    expect(screen.getByText("of 5 in line")).toBeInTheDocument();
    expect(screen.queryByText("Waitlisted")).not.toBeInTheDocument();
  });

  it("keeps a regular waitlist labeled Waitlisted", () => {
    renderCards(application({ status: "waitlisted", walk_in_queue: null }));

    expect(screen.getByText("Waitlisted")).toBeInTheDocument();
    expect(screen.queryByText("Walk-in")).not.toBeInTheDocument();
    expect(screen.getByText("Application status")).toBeInTheDocument();
  });

  it("refreshes the spot without navigating and disables the button while pending", async () => {
    let resolveRefresh!: () => void;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    renderCards(
      application({
        status: "waitlisted",
        walk_in_queue: { position: 2, length: 5 },
      }),
      refresh,
    );

    const button = screen.getByRole("button", { name: "Refresh my spot" });
    fireEvent.click(button);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(screen.getByTestId("current-path")).toHaveTextContent("/app");

    await act(async () => {
      resolveRefresh();
    });

    expect(button).toBeEnabled();
    expect(screen.getByTestId("current-path")).toHaveTextContent("/app");
  });

  it("hides the refresh button when no callback is provided", () => {
    renderCards(
      application({
        status: "waitlisted",
        walk_in_queue: { position: 2, length: 5 },
      }),
    );

    expect(
      screen.queryByRole("button", { name: "Refresh my spot" }),
    ).not.toBeInTheDocument();
  });

  it("hides the refresh button when the hacker is not queued", () => {
    renderCards(
      application({ status: "waitlisted", walk_in_queue: null }),
      vi.fn().mockResolvedValue(undefined),
    );

    expect(
      screen.queryByRole("button", { name: "Refresh my spot" }),
    ).not.toBeInTheDocument();
  });
});
