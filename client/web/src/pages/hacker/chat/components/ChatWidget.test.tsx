import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  POYO_NUDGE_EVERY_MS,
  POYO_NUDGE_FIRST_MS,
  POYO_NUDGE_SHOW_MS,
  POYO_NUDGES,
} from "../poyo";
import { useChatStore } from "../store";
import { ChatWidget } from "./ChatWidget";

const api = vi.hoisted(() => ({
  sendChat: vi.fn(),
  fetchChatStatus: vi.fn(),
}));
vi.mock("../api", () => ({
  sendChat: api.sendChat,
  fetchChatStatus: api.fetchChatStatus,
}));

function renderWidget() {
  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <ChatWidget />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useChatStore.setState(useChatStore.getInitialState(), true);
  // jsdom has no matchMedia; this is a desktop-width, mouse-driven browser.
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ChatWidget", () => {
  it("stays hidden when the assistant is not configured", async () => {
    api.fetchChatStatus.mockResolvedValue({
      status: 200,
      data: { enabled: false },
    });
    renderWidget();

    await vi.waitFor(() => expect(api.fetchChatStatus).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: "Ask Poyo, the event assistant" }),
    ).not.toBeInTheDocument();
  });

  it("opens and closes the assistant from the launcher", async () => {
    const user = userEvent.setup();
    api.fetchChatStatus.mockResolvedValue({
      status: 200,
      data: { enabled: true },
    });
    renderWidget();

    await user.click(
      await screen.findByRole("button", {
        name: "Ask Poyo, the event assistant",
      }),
    );
    expect(
      screen.getByRole("dialog", { name: "Event assistant" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ask Poyo, the event assistant" }),
    ).toHaveFocus();
  });

  it("won't open the chat while the account is blocked", async () => {
    const user = userEvent.setup();
    api.fetchChatStatus.mockResolvedValue({
      status: 200,
      data: {
        enabled: true,
        blocked_until: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
    });
    renderWidget();

    const launcher = await screen.findByRole("button", {
      name: /^Poyo isn't talking to you until/,
    });
    expect(launcher).toHaveAttribute("aria-disabled", "true");
    await user.click(launcher);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("nudges now and then from the corner while the chat is closed", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    api.fetchChatStatus.mockResolvedValue({
      status: 200,
      data: { enabled: true },
    });
    useChatStore.setState({ enabled: true });
    renderWidget();

    act(() => vi.advanceTimersByTime(POYO_NUDGE_FIRST_MS - 1));
    expect(screen.queryByText(POYO_NUDGES[0])).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText(POYO_NUDGES[0])).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(POYO_NUDGE_SHOW_MS));
    expect(screen.queryByText(POYO_NUDGES[0])).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(POYO_NUDGE_EVERY_MS));
    expect(screen.getByText(POYO_NUDGES[0])).toBeInTheDocument();

    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
