import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ExistingAccounts } from "../store";
import type { ExistingUser, SponsorAccess } from "../types";
import { ExistingAccountsDialog } from "./ExistingAccountsDialog";

const access: SponsorAccess = {
  id: "a1",
  sponsor_id: "s1",
  sponsor_name: "Acme",
  email: null,
  domain: "acme.com",
  expires_at: "2026-12-01T05:59:59Z",
  sponsor_tier: "Gold",
  onsite_interviews: false,
  created_at: "2026-10-01T15:00:00Z",
  updated_at: "2026-10-01T15:00:00Z",
};

function user(id: string, overrides: Partial<ExistingUser> = {}): ExistingUser {
  return {
    id,
    email: `${id}@acme.com`,
    role: "hacker",
    first_name: null,
    last_name: null,
    ...overrides,
  };
}

function renderDialog(
  existing: ExistingAccounts | null,
  props: Partial<Parameters<typeof ExistingAccountsDialog>[0]> = {},
) {
  const onMakeSponsor = vi.fn();
  const onDismiss = vi.fn();
  render(
    <ExistingAccountsDialog
      existing={existing}
      switchingUserId={null}
      onMakeSponsor={onMakeSponsor}
      onDismiss={onDismiss}
      {...props}
    />,
  );
  return { onMakeSponsor, onDismiss };
}

describe("ExistingAccountsDialog", () => {
  it("stays closed with nothing to show", () => {
    renderDialog(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers the switch to hackers only", async () => {
    const userEv = userEvent.setup();
    const hacker = user("u1", { first_name: "Ada", last_name: "Lovelace" });
    const { onMakeSponsor } = renderDialog({
      access,
      users: [
        hacker,
        user("u2", { role: "admin" }),
        user("u3", { role: "sponsor" }),
      ],
      count: 3,
    });

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("3 accounts already exist for @acme.com");
    expect(within(dialog).getByText("Ada Lovelace")).toBeInTheDocument();
    expect(within(dialog).getByText("Admin")).toBeInTheDocument();
    expect(within(dialog).getByText("Sponsor")).toBeInTheDocument();

    const buttons = within(dialog).getAllByRole("button", {
      name: "Make sponsor",
    });
    expect(buttons).toHaveLength(1);
    await userEv.click(buttons[0]);
    expect(onMakeSponsor).toHaveBeenCalledWith(hacker);
  });

  it("singular title for one email match and no switch for a non-hacker", () => {
    renderDialog({
      access: { ...access, domain: null, email: "ops@acme.com" },
      users: [user("u2", { email: "ops@acme.com", role: "super_admin" })],
      count: 1,
    });

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "An account already exists for ops@acme.com",
    );
    expect(dialog).toHaveTextContent("nothing to switch");
    expect(
      within(dialog).queryByRole("button", { name: "Make sponsor" }),
    ).not.toBeInTheDocument();
  });

  it("says when the list is capped", () => {
    renderDialog({ access, users: [user("u1")], count: 48 });
    expect(screen.getByRole("dialog")).toHaveTextContent("Showing 1 of 48");
  });

  it("locks the other actions while one switch is in flight", () => {
    renderDialog(
      { access, users: [user("u1"), user("u2")], count: 2 },
      { switchingUserId: "u1" },
    );

    const buttons = screen.getAllByRole("button", { name: "Make sponsor" });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toBeDisabled();
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
  });

  it("dismisses from Done", async () => {
    const userEv = userEvent.setup();
    const { onDismiss } = renderDialog({
      access,
      users: [user("u1")],
      count: 1,
    });

    await userEv.click(screen.getByRole("button", { name: "Done" }));

    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
