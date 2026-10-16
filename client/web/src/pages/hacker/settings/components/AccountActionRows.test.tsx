import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { DeleteAccountRow } from "./AccountActionRows";

vi.mock("@/shared/lib/api", () => ({
  deleteRequest: vi.fn(),
  errorAlert: vi.fn(),
}));

async function openConfirm() {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <DeleteAccountRow />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Delete account" }));
  return user;
}

describe("DeleteAccountRow", () => {
  it("keeps Delete disabled until the user types delete", async () => {
    const user = await openConfirm();
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm).toBeDisabled();

    await user.type(screen.getByLabelText(/to confirm/), "delet");
    expect(confirm).toBeDisabled();

    await user.type(screen.getByLabelText(/to confirm/), "e");
    expect(confirm).toBeEnabled();
  });

  it("clears the typed word when the confirmation closes", async () => {
    const user = await openConfirm();
    await user.type(screen.getByLabelText(/to confirm/), "delete");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Delete account" }));
    expect(screen.getByLabelText(/to confirm/)).toHaveValue("");
  });
});
