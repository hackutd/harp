import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ForfeitSpotsButton } from "./ForfeitSpotsButton";

const api = vi.hoisted(() => ({ forfeitRSVPs: vi.fn() }));
vi.mock("../api", () => api);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

async function confirm(ids: string[], onForfeited = vi.fn()) {
  const user = userEvent.setup();
  render(<ForfeitSpotsButton applicationIds={ids} onForfeited={onForfeited} />);
  await user.click(screen.getByRole("button", { name: /^Give up/ }));
  await user.click(
    screen.getByRole("button", { name: `Give up ${ids.length} spots` }),
  );
  return onForfeited;
}

describe("ForfeitSpotsButton", () => {
  it("is disabled with nothing ticked", () => {
    render(<ForfeitSpotsButton applicationIds={[]} onForfeited={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Give up 0 spots" }),
    ).toBeDisabled();
  });

  it("gives up the ticked spots and reports the skipped", async () => {
    api.forfeitRSVPs.mockResolvedValue({
      status: 200,
      data: { forfeited: 1, skipped: 1 },
    });

    const onForfeited = await confirm(["a", "b"]);

    expect(api.forfeitRSVPs).toHaveBeenCalledWith(["a", "b"]);
    await vi.waitFor(() => expect(onForfeited).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledWith(
      "Gave up 1 spot. 1 skipped: they RSVP'd first or aren't released.",
    );
  });

  it("stays open and does not refresh when the request fails", async () => {
    api.forfeitRSVPs.mockResolvedValue({ status: 500, error: "boom" });

    const onForfeited = await confirm(["a", "b"]);

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("boom"));
    expect(onForfeited).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
