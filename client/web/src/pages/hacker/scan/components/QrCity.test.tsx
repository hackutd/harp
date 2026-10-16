import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QrCity } from "./QrCity";

const { sceneState } = vi.hoisted(() => ({
  sceneState: {
    shouldThrow: false,
    instances: [] as {
      setProgress: ReturnType<typeof vi.fn>;
      setSize: ReturnType<typeof vi.fn>;
      orbitBy: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }[],
  },
}));

vi.mock("../city/QrCityScene", () => ({
  QrCityScene: class {
    setProgress = vi.fn();
    setSize = vi.fn();
    orbitBy = vi.fn();
    dispose = vi.fn();
    constructor() {
      if (sceneState.shouldThrow) throw new Error("no webgl");
      sceneState.instances.push(this);
    }
  },
}));

const USER_ID = "3f2d9c6e-8a1b-4c7d-9e0f-123456789abc";

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches }));
}

describe("QrCity", () => {
  beforeEach(() => {
    sceneState.shouldThrow = false;
    sceneState.instances.length = 0;
    localStorage.clear();
  });

  it("renders the vector QR with the quiet zone baked into the viewBox", async () => {
    stubReducedMotion(true);
    render(<QrCity value={USER_ID} />);
    const svg = screen.getByRole("img", { name: "Your QR code" });
    expect(svg).toHaveAttribute("viewBox", "0 0 37 37");
    expect(svg.querySelector("path")?.getAttribute("d")).toMatch(/^M4 4h7/);
    await waitFor(() => expect(sceneState.instances).toHaveLength(1));
  });

  it("starts on the city and toggles to the QR on tap", async () => {
    stubReducedMotion(true);
    const user = userEvent.setup();
    render(<QrCity value={USER_ID} />);

    const button = await screen.findByRole("button", {
      name: "Show my QR code",
    });
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByText("Drag to look around, tap to show your QR code"),
    ).toBeInTheDocument();
    const svg = screen.getByRole("img", { name: "Your QR code" });
    expect(svg.style.opacity).toBe("0");

    await user.click(button);

    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Tap to return to the city")).toBeInTheDocument();
    expect(svg.style.opacity).toBe("1");
    const scene = sceneState.instances[0];
    expect(scene.setProgress).toHaveBeenLastCalledWith(1);

    await user.click(button);
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(svg.style.opacity).toBe("0");
    expect(scene.setProgress).toHaveBeenLastCalledWith(0);
  });

  it("reopens on the view picked last time", async () => {
    stubReducedMotion(true);
    const user = userEvent.setup();
    const { unmount } = render(<QrCity value={USER_ID} />);
    const button = await screen.findByRole("button", {
      name: "Show my QR code",
    });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    unmount();

    render(<QrCity value={USER_ID} />);
    const reopened = screen.getByRole("button", {
      name: "Return to the city view",
    });
    expect(reopened).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("img", { name: "Your QR code" }).style.opacity,
    ).toBe("1");
    await waitFor(() =>
      expect(sceneState.instances.at(-1)?.setProgress).toHaveBeenCalledWith(1),
    );
  });

  it("orbits the city on drag without showing the QR", async () => {
    stubReducedMotion(true);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    const user = userEvent.setup();
    render(<QrCity value={USER_ID} />);

    const button = await screen.findByRole("button", {
      name: "Show my QR code",
    });
    await waitFor(() => expect(button).toBeEnabled());
    const scene = sceneState.instances[0];

    await user.pointer([
      { keys: "[MouseLeft>]", target: button, coords: { x: 10, y: 10 } },
      { target: button, coords: { x: 60, y: 20 } },
      { keys: "[/MouseLeft]", target: button },
    ]);

    expect(scene.orbitBy).toHaveBeenCalled();
    expect(button).toHaveAttribute("aria-pressed", "false");

    await user.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
  });

  it("falls back to the plain QR when WebGL is unavailable", async () => {
    stubReducedMotion(true);
    sceneState.shouldThrow = true;
    render(<QrCity value={USER_ID} />);

    await screen.findByText("Show this at check-in, meals, and events");
    const svg = screen.getByRole("img", { name: "Your QR code" });
    expect(svg.style.opacity).toBe("1");
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("disposes the scene on unmount", async () => {
    stubReducedMotion(true);
    const { unmount } = render(<QrCity value={USER_ID} />);
    await waitFor(() => expect(sceneState.instances).toHaveLength(1));
    unmount();
    expect(sceneState.instances[0].dispose).toHaveBeenCalledTimes(1);
  });
});
