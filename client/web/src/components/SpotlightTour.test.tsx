import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SpotlightTour, type TourStep } from "./SpotlightTour";

const STEPS: TourStep[] = [
  { target: '[data-tour="a"]', title: "First", body: "One" },
  { target: '[data-tour="missing"]', title: "Missing", body: "Never shown" },
  { target: '[data-tour="b"]', title: "Last", body: "Two" },
];

function renderTour(onDone = vi.fn()) {
  render(
    <>
      <button data-tour="a">a</button>
      <button data-tour="b">b</button>
      <SpotlightTour steps={STEPS} onDone={onDone} />
    </>,
  );
  return onDone;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // jsdom lays nothing out: give the tour's targets a size so they count as
  // visible.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return this.matches("[data-tour]")
        ? new DOMRect(10, 10, 100, 20)
        : new DOMRect();
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("SpotlightTour", () => {
  it("spotlights each step, skipping a target that never renders", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onDone = renderTour();

    expect(
      await screen.findByRole("dialog", { name: "First" }),
    ).toHaveTextContent("1 of 3");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await advance(3500);
    expect(
      await screen.findByRole("dialog", { name: "Last" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Never shown")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("goes back past a missing step", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderTour();

    await user.click(await screen.findByRole("button", { name: "Next" }));
    await advance(3500);
    await user.click(await screen.findByRole("button", { name: "Back" }));
    await advance(3500);

    expect(
      await screen.findByRole("dialog", { name: "First" }),
    ).toBeInTheDocument();
  });

  it("ends on Skip tour", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onDone = renderTour();

    await user.click(await screen.findByRole("button", { name: "Skip tour" }));
    expect(onDone).toHaveBeenCalledOnce();
  });
});
