import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PhotoCropDialog } from "./PhotoCropDialog";

// jsdom never loads images; this one "loads" the moment it gets a src.
class LoadedImage {
  naturalWidth = 800;
  naturalHeight = 1000;
  crossOrigin = "";
  referrerPolicy = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  vi.stubGlobal("Image", LoadedImage);
  Element.prototype.setPointerCapture ??= () => {};
});

afterEach(() => vi.unstubAllGlobals());

async function renderWithPhoto() {
  render(
    <PhotoCropDialog
      onClose={() => {}}
      currentUrl="https://example.com/me.jpg"
      fallback="CB"
      busy={false}
      onSave={async () => true}
    />,
  );
  return screen.findByRole("application");
}

describe("PhotoCropDialog pinch", () => {
  it("survives a finger lifting before React applies the zoom", async () => {
    const frame = await renderWithPhoto();
    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("aria-valuenow", "1");

    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(frame, { pointerId: 2, clientX: 200, clientY: 100 });
    // One batch: the moves queue zoom updates and the lift empties the
    // pointer map before the second one runs.
    act(() => {
      fireEvent.pointerMove(frame, {
        pointerId: 2,
        clientX: 250,
        clientY: 100,
      });
      fireEvent.pointerMove(frame, {
        pointerId: 2,
        clientX: 300,
        clientY: 100,
      });
      fireEvent.pointerUp(frame, { pointerId: 2, clientX: 300, clientY: 100 });
      fireEvent.pointerUp(frame, { pointerId: 1, clientX: 100, clientY: 100 });
    });

    expect(slider).toHaveAttribute("aria-valuenow", "2");
  });

  it("drags with one finger", async () => {
    const frame = await renderWithPhoto();
    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 120, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 120, clientY: 100 });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "1");
  });
});
