import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useDirectoryStore } from "../store";
import { DirectoryWelcome } from "./DirectoryWelcome";

const api = vi.hoisted(() => ({
  markDirectoryWelcomed: vi.fn(),
  fetchDirectory: vi.fn(),
  fetchDirectoryStatus: vi.fn(),
}));
vi.mock("../api", () => api);
vi.mock("@/components/confetti", () => ({ fireAcceptedConfetti: vi.fn() }));
const fetchHackathonConfig = vi.hoisted(() => vi.fn());
vi.mock("@/pages/hacker/dashboard/api", () => ({ fetchHackathonConfig }));

const status = {
  access: true,
  preview: false,
  welcomed: false,
  pending_requests: 0,
};

beforeEach(() => {
  useDirectoryStore.setState(useDirectoryStore.getInitialState(), true);
  api.markDirectoryWelcomed.mockResolvedValue({ status: 204 });
  fetchHackathonConfig.mockResolvedValue({
    status: 200,
    data: { hackathon_name: "HackUTD" },
  });
});

describe("DirectoryWelcome", () => {
  it("thanks a hacker who hasn't seen it and starts the tour", async () => {
    useDirectoryStore.setState({ status });
    const onShowAround = vi.fn();
    render(<DirectoryWelcome onShowAround={onShowAround} />);

    expect(
      await screen.findByText(/HackUTD is only what it is/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Show me around" }),
    );

    expect(onShowAround).toHaveBeenCalled();
    expect(api.markDirectoryWelcomed).toHaveBeenCalled();
    expect(useDirectoryStore.getState().status?.welcomed).toBe(true);
  });

  it("marks it seen without a tour on maybe later", async () => {
    useDirectoryStore.setState({ status });
    const onShowAround = vi.fn();
    render(<DirectoryWelcome onShowAround={onShowAround} />);

    await userEvent.click(screen.getByRole("button", { name: "Maybe later" }));
    expect(onShowAround).not.toHaveBeenCalled();
    expect(api.markDirectoryWelcomed).toHaveBeenCalled();
  });

  it.each([
    ["already welcomed", { ...status, welcomed: true }],
    ["an admin preview", { ...status, preview: true }],
  ])("stays closed when %s", (_, s) => {
    useDirectoryStore.setState({ status: s });
    render(<DirectoryWelcome onShowAround={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
