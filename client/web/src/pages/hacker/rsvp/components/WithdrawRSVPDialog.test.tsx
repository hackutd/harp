import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WithdrawRSVPDialog } from "./WithdrawRSVPDialog";

const api = vi.hoisted(() => ({ withdrawMyRSVP: vi.fn() }));
vi.mock("../api", () => api);

const sharedApi = vi.hoisted(() => ({ errorAlert: vi.fn() }));
vi.mock("@/shared/lib/api", () => sharedApi);

const withdrawn = {
  rsvp_status: "withdrawn",
  rsvp_responses: {},
  rsvp_submitted_at: null,
  rsvp_schema: [],
  rsvp_enabled: true,
};

async function openDialog() {
  const user = userEvent.setup();
  render(<WithdrawRSVPDialog onWithdrawn={onWithdrawn} />);
  await user.click(
    screen.getByRole("button", {
      name: "I can't make it anymore, withdraw my RSVP",
    }),
  );
  return {
    user,
    input: screen.getByLabelText(/to confirm/),
    withdraw: screen.getByRole("button", { name: "Withdraw" }),
  };
}

const onWithdrawn = vi.fn();

describe("WithdrawRSVPDialog", () => {
  it("warns that they can no longer attend", async () => {
    await openDialog();
    expect(
      screen.getByText(/no longer be able to attend the event/),
    ).toBeInTheDocument();
  });

  it.each(["", "withdra", "withdraw now"])(
    "keeps Withdraw disabled for %j",
    async (typed) => {
      const { user, input, withdraw } = await openDialog();
      if (typed) await user.type(input, typed);

      expect(withdraw).toBeDisabled();
      await user.click(withdraw);
      expect(api.withdrawMyRSVP).not.toHaveBeenCalled();
    },
  );

  it.each(["withdraw", " Withdraw ", "WITHDRAW"])(
    "withdraws once %j is typed",
    async (typed) => {
      api.withdrawMyRSVP.mockResolvedValue({ status: 200, data: withdrawn });
      const { user, input, withdraw } = await openDialog();

      await user.type(input, typed);
      await user.click(withdraw);

      expect(api.withdrawMyRSVP).toHaveBeenCalledOnce();
      await vi.waitFor(() =>
        expect(onWithdrawn).toHaveBeenCalledWith(withdrawn),
      );
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    },
  );

  it("stays open and alerts when the withdrawal is refused", async () => {
    const failure = { status: 409, error: "already checked in" };
    api.withdrawMyRSVP.mockResolvedValue(failure);
    const { user, input, withdraw } = await openDialog();

    await user.type(input, "withdraw");
    await user.click(withdraw);

    await vi.waitFor(() =>
      expect(sharedApi.errorAlert).toHaveBeenCalledWith(failure),
    );
    expect(onWithdrawn).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
