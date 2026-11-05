import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { makePrintJob } from "@/shared/lib/prints.fixtures";

import { PrintDetails, PrintJobCard } from "./PrintJobCard";

function renderCard(overrides: Parameters<typeof makePrintJob>[0] = {}) {
  const onCancel = vi.fn();
  const onFix = vi.fn();
  const job = makePrintJob(overrides);
  render(
    <PrintDetails
      job={job}
      cancelling={false}
      onCancel={onCancel}
      onFix={onFix}
    />,
  );
  return { job, onCancel, onFix };
}

describe("PrintDetails", () => {
  it.each(["queued", "picked_up"] as const)(
    "shows a %s print as the picture of its model",
    (status) => {
      renderCard({ status });
      expect(
        screen.getByRole("img", { name: "Preview of mount.stl" }),
      ).toHaveAttribute(
        "src",
        "/v1/prints/job-1/preview?v=0123456789abcdef0123456789abcdef",
      );
    },
  );

  it("leaves out a picture that won't load", () => {
    renderCard({ status: "pending" });
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows a queued print's place in line", () => {
    renderCard({ status: "queued", queue_position: 3 });
    expect(screen.getByText("In the queue")).toBeInTheDocument();
    expect(screen.getByText("3 prints ahead of yours")).toBeInTheDocument();
  });

  it("shows the printer and the finish time in local time", () => {
    renderCard({
      status: "printing",
      printer_name: "Printer 3",
      started_at: "2026-11-07T20:00:00Z",
      est_minutes: 90,
    });
    expect(screen.getByText("Done around 3:30 PM")).toBeInTheDocument();
    expect(screen.getByText(/On Printer 3/)).toBeInTheDocument();
  });

  it("asks for a fixed file with the desk's message", async () => {
    const { job, onFix } = renderCard({
      status: "changes_requested",
      staff_message: "It's 400 mm wide; scale it down.",
    });
    expect(
      screen.getByText("It's 400 mm wide; scale it down."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fix or reply" }));
    expect(onFix).toHaveBeenCalledWith(job);
  });

  it("shows the team's reply once it's back in review", () => {
    renderCard({ status: "pending", team_message: "Print it as is" });
    expect(screen.getByText("Print it as is")).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Reply to the print desk" }),
    ).not.toBeInTheDocument();
  });

  it.each(["printing", "ready", "picked_up", "rejected"] as const)(
    "can't be cancelled once %s",
    (status) => {
      renderCard({ status });
      expect(
        screen.queryByRole("button", { name: "Cancel print" }),
      ).not.toBeInTheDocument();
    },
  );

  it("cancels after confirming", async () => {
    const { onCancel } = renderCard({ status: "queued", queue_position: 0 });
    await userEvent.click(screen.getByRole("button", { name: "Cancel print" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (b) => b.textContent === "Cancel print",
      )!,
    );
    expect(onCancel).toHaveBeenCalledWith("job-1");
  });

  it("marks where a print is on its steps", () => {
    renderCard({ status: "printing" });
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
  });
});

describe("PrintJobCard", () => {
  it("sums a queued print up in a line and opens its details", async () => {
    const onOpen = vi.fn();
    const job = makePrintJob({ status: "queued", queue_position: 2 });
    render(<PrintJobCard job={job} onOpen={onOpen} onFix={vi.fn()} />);
    expect(screen.getByText("mount.stl")).toBeInTheDocument();
    expect(screen.getByText("2 prints ahead of yours")).toBeInTheDocument();
    expect(screen.queryByText(/Team:/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /mount\.stl/ }));
    expect(onOpen).toHaveBeenCalledWith(job);
  });

  it("keeps the fix upload on the card", async () => {
    const onFix = vi.fn();
    const job = makePrintJob({
      status: "changes_requested",
      staff_message: "Scale it down.",
    });
    render(<PrintJobCard job={job} onOpen={vi.fn()} onFix={onFix} />);
    expect(screen.getByText("Scale it down.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fix or reply" }));
    expect(onFix).toHaveBeenCalledWith(job);
  });
});
