import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ScheduleTag } from "@/types";

import { ScheduleTagMenu } from "./ScheduleTagMenu";

function tag(overrides: Partial<ScheduleTag> = {}): ScheduleTag {
  return {
    id: "tag-food",
    name: "Food",
    color: "orange",
    display_order: 0,
    created_at: "2026-03-14T15:00:00Z",
    updated_at: "2026-03-14T15:00:00Z",
    ...overrides,
  };
}

function renderMenu(
  overrides: Partial<Parameters<typeof ScheduleTagMenu>[0]> = {},
) {
  const props = {
    scheduleTags: [tag()],
    selectedName: "Food",
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onUpdate: vi.fn(),
    onDelete: vi.fn().mockResolvedValue(true),
    countOtherEvents: vi.fn().mockReturnValue(3),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<ScheduleTagMenu {...props} />);
  return props;
}

async function openDeleteConfirm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Edit Food" }));
  await user.click(screen.getByRole("button", { name: "Delete Food" }));
}

describe("ScheduleTagMenu delete", () => {
  it("asks before deleting and says how many events lose the tag", async () => {
    const user = userEvent.setup();
    const props = renderMenu();

    await openDeleteConfirm(user);

    expect(props.onDelete).not.toHaveBeenCalled();
    expect(
      screen.getByText("Are you sure? Removes it from 3 other events."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete tag" }),
    ).toBeInTheDocument();
    // The name field closes; the tag is back to a normal row.
    expect(screen.queryByLabelText("Tag name")).not.toBeInTheDocument();
  });

  it("only asks 'Are you sure?' when no other event has the tag", async () => {
    const user = userEvent.setup();
    renderMenu({ countOtherEvents: vi.fn().mockReturnValue(0) });

    await openDeleteConfirm(user);

    expect(screen.getByText("Are you sure?")).toBeInTheDocument();
  });

  it("deletes on confirm and clears the event's tag when it was selected", async () => {
    const user = userEvent.setup();
    const props = renderMenu();

    await openDeleteConfirm(user);
    await user.click(screen.getByRole("button", { name: "Delete tag" }));

    expect(props.onDelete).toHaveBeenCalledWith(props.scheduleTags[0]);
    expect(props.onSelect).toHaveBeenCalledWith("");
    expect(
      screen.queryByRole("button", { name: "Delete tag" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the tag on cancel", async () => {
    const user = userEvent.setup();
    const props = renderMenu();

    await openDeleteConfirm(user);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(props.onDelete).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Delete tag" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Food" })).toBeInTheDocument();
  });

  it("drops a typed rename when the trash is clicked instead", async () => {
    const user = userEvent.setup();
    const props = renderMenu();

    await user.click(screen.getByRole("button", { name: "Edit Food" }));
    await user.type(screen.getByLabelText("Tag name"), " & Drinks");
    await user.click(screen.getByRole("button", { name: "Delete Food" }));

    expect(screen.queryByText(/This renames/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete tag" }),
    ).toBeInTheDocument();
    expect(props.onUpdate).not.toHaveBeenCalled();
  });
});
