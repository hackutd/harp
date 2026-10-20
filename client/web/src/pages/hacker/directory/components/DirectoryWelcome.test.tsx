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
vi.mock("@/components/confetti", () => ({
  fireAcceptedConfetti: vi.fn(),
  PARTY_COLORS: [],
}));
const fetchHackathonConfig = vi.hoisted(() => vi.fn());
vi.mock("@/pages/hacker/dashboard/api", () => ({ fetchHackathonConfig }));
const role = vi.hoisted(() => ({ current: "hacker" }));
vi.mock("@/shared/stores", () => ({
  useUserStore: (select: (s: { user: { role: string } }) => unknown) =>
    select({ user: { role: role.current } }),
}));

const status = {
  access: true,
  welcomed: false,
  pending_requests: 0,
};

beforeEach(() => {
  role.current = "hacker";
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

  it("reopens on replay without marking it seen again", async () => {
    useDirectoryStore.setState({ status: { ...status, welcomed: true } });
    const onShowAround = vi.fn();
    const onClose = vi.fn();
    render(
      <DirectoryWelcome replay onShowAround={onShowAround} onClose={onClose} />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Show me around" }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(onShowAround).toHaveBeenCalled();
    expect(api.markDirectoryWelcomed).not.toHaveBeenCalled();
  });

  it("marks it seen without a tour on maybe later", async () => {
    useDirectoryStore.setState({ status });
    const onShowAround = vi.fn();
    render(<DirectoryWelcome onShowAround={onShowAround} />);

    await userEvent.click(screen.getByRole("button", { name: "Maybe later" }));
    expect(onShowAround).not.toHaveBeenCalled();
    expect(api.markDirectoryWelcomed).toHaveBeenCalled();
  });

  it.each(["admin", "super_admin"])(
    "shows a %s the same thank-you as a hacker",
    async (r) => {
      role.current = r;
      useDirectoryStore.setState({ status });
      render(<DirectoryWelcome onShowAround={vi.fn()} />);

      expect(
        await screen.findByText(/HackUTD is only what it is/),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Welcome to the directory" }),
      ).toBeInTheDocument();
    },
  );

  it("skips the RSVP thank-you for a sponsor", async () => {
    role.current = "sponsor";
    useDirectoryStore.setState({ status });
    const onShowAround = vi.fn();
    render(<DirectoryWelcome onShowAround={onShowAround} />);

    expect(
      screen.getByRole("heading", { name: "Welcome to the directory" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Thank you for RSVPing/)).not.toBeInTheDocument();
    expect(fetchHackathonConfig).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Show me around" }),
    );
    expect(onShowAround).toHaveBeenCalled();
  });

  it("stays closed once welcomed", () => {
    useDirectoryStore.setState({ status: { ...status, welcomed: true } });
    render(<DirectoryWelcome onShowAround={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
