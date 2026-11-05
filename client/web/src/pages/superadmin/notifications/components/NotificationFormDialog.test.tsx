import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { MealGroupOption, ScheduledNotification } from "../types";
import { NotificationFormDialog } from "./NotificationFormDialog";

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

const mealGroups: MealGroupOption[] = [
  { name: "A", count: 3 },
  { name: "B", count: 1 },
];

function notification(
  overrides: Partial<ScheduledNotification> = {},
): ScheduledNotification {
  return {
    id: "n-1",
    title: "Lunch",
    body: "Lunch is ready",
    url: null,
    target_role: null,
    target_meal_group: null,
    scheduled_at: "2030-01-01T18:00:00Z",
    sent_at: null,
    recipient_count: 0,
    schedule_id: null,
    claimed_at: null,
    attempts: 0,
    failed_at: null,
    last_error: null,
    created_by: "admin",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function renderDialog(
  existing: ScheduledNotification | null,
  onSubmit = vi.fn().mockResolvedValue(true),
) {
  render(
    <NotificationFormDialog
      open
      onOpenChange={() => {}}
      notification={existing}
      mealGroups={mealGroups}
      saving={false}
      onSubmit={onSubmit}
    />,
  );
  return onSubmit;
}

describe("NotificationFormDialog meal group targeting", () => {
  it("sends to a meal group picked from the target select", async () => {
    const user = userEvent.setup();
    const onSubmit = renderDialog(notification());

    await user.click(screen.getByRole("combobox", { name: "Target audience" }));
    await user.click(
      screen.getByRole("option", { name: "Group B (1 hacker)" }),
    );

    expect(
      screen.getByText(/Recipients are resolved at send time/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        target_role: "hacker",
        target_meal_group: "B",
      }),
    );
  });

  it("restores a meal group target when editing", async () => {
    const user = userEvent.setup();
    const onSubmit = renderDialog(
      notification({ target_role: "hacker", target_meal_group: "A" }),
    );

    expect(
      screen.getByRole("combobox", { name: "Target audience" }),
    ).toHaveTextContent("Group A (3 hackers)");

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        target_role: "hacker",
        target_meal_group: "A",
      }),
    );
  });

  it("sends a role target with no meal group and no hint", async () => {
    const user = userEvent.setup();
    const onSubmit = renderDialog(notification({ target_role: "admin" }));

    expect(
      screen.queryByText(/Recipients are resolved at send time/),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        target_role: "admin",
        target_meal_group: null,
      }),
    );
  });
});
