import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CLOSE_DISTANCE, useSwipeDownToClose } from "./useSwipeDownToClose";

function Panel({ onClose }: { onClose: () => void }) {
  const swipe = useSwipeDownToClose(onClose);
  return (
    <div data-testid="panel" {...swipe}>
      <textarea aria-label="note" />
    </div>
  );
}

const pull = (el: Element, dx: number, dy: number) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 0, clientY: 0 }] });
  fireEvent.touchMove(el, { touches: [{ clientX: dx, clientY: dy }] });
  fireEvent.touchEnd(el, { touches: [] });
};

describe("useSwipeDownToClose", () => {
  it("closes past the distance and springs back short of it", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    const panel = screen.getByTestId("panel");

    pull(panel, 0, CLOSE_DISTANCE - 10);
    expect(onClose).not.toHaveBeenCalled();
    expect(panel.style.transform).toBe("");

    pull(panel, 0, CLOSE_DISTANCE + 10);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("ignores sideways swipes and pulls that start in a text field", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);

    pull(screen.getByTestId("panel"), 300, CLOSE_DISTANCE + 10);
    pull(screen.getByLabelText("note"), 0, CLOSE_DISTANCE + 10);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores pulls in an inner scroller that isn't at its top", () => {
    const onClose = vi.fn();
    function Nested() {
      const swipe = useSwipeDownToClose(onClose);
      return (
        <div {...swipe}>
          <div data-testid="scroller">
            <p>details</p>
          </div>
        </div>
      );
    }
    render(<Nested />);
    const scroller = screen.getByTestId("scroller");

    scroller.scrollTop = 40;
    pull(screen.getByText("details"), 0, CLOSE_DISTANCE + 10);
    expect(onClose).not.toHaveBeenCalled();

    scroller.scrollTop = 0;
    pull(screen.getByText("details"), 0, CLOSE_DISTANCE + 10);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
