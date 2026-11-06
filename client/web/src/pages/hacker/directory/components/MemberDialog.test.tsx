import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useDirectoryStore } from "../store";
import type { DirectoryConnection, DirectoryMember } from "../types";
import { MemberDialog } from "./MemberDialog";

const api = vi.hoisted(() => ({
  connectWith: vi.fn(),
  acceptConnection: vi.fn(),
  declineConnection: vi.fn(),
  removeConnection: vi.fn(),
  setMemberHidden: vi.fn(),
  fetchDirectory: vi.fn(),
  fetchDirectoryStatus: vi.fn(),
}));
vi.mock("../api", () => api);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const confetti = vi.hoisted(() => ({
  fireAcceptedConfetti: vi.fn(),
  PARTY_COLORS: [],
}));
vi.mock("@/components/confetti", () => confetti);

function member(overrides: Partial<DirectoryMember> = {}): DirectoryMember {
  return {
    teammates_wanted: 2,
    user_id: "bo",
    first_name: "Bo",
    role: "hacker",
    company: null,
    team_name: null,
    team_id: null,
    display_name: null,
    pronouns: "they/them",
    title: null,
    icebreaker_question: "learn",
    icebreaker_answer: "Cold brew",
    skills: ["Rust"],
    interests: ["Game Dev"],
    pace: "locked_in",
    contacts: [],
    discord: null,
    hidden: false,
    connection: null,
    photo_url: null,
    photo_thumb_url: null,
    hidden_by_self: false,
    ...overrides,
  };
}

function conn(
  overrides: Partial<DirectoryConnection> = {},
): DirectoryConnection {
  return {
    id: "c1",
    status: "pending",
    outgoing: false,
    note: null,
    created_at: "2026-10-01T00:00:00Z",
    ...overrides,
  };
}

function renderDialog(
  m: DirectoryMember,
  props: {
    isSelf?: boolean;
    canModerate?: boolean;
    connectBlock?: "hidden" | "incomplete" | null;
    onOpenChange?: (open: boolean) => void;
  } = {},
) {
  useDirectoryStore.setState({
    page: {
      members: [m],
      total: 1,
      page_size: 40,
      listed: 1,
      companies: [],
      me: null,
    },
  });
  render(
    <MemoryRouter>
      <MemberDialog
        member={m}
        onOpenChange={props.onOpenChange ?? vi.fn()}
        isSelf={props.isSelf ?? false}
        canModerate={props.canModerate ?? false}
        connectBlock={props.connectBlock ?? null}
      />
    </MemoryRouter>,
  );
}

// The dialog lays out for phones by viewport width; jsdom's 1024px is desktop.
const mediaQuery = () => ({
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
});

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaQuery);
  useDirectoryStore.setState(useDirectoryStore.getInitialState(), true);
  api.fetchDirectoryStatus.mockResolvedValue({ status: 200, data: null });
});

describe("MemberDialog", () => {
  it("shows the card but keeps contacts locked before connecting", () => {
    renderDialog(member());
    expect(screen.getByText("Cold brew")).toBeInTheDocument();
    expect(screen.getByText("Rust")).toBeInTheDocument();
    expect(screen.getByText("Looking for 2 teammates")).toBeInTheDocument();
    expect(
      screen.getByText(/connect to see their contacts/i),
    ).toBeInTheDocument();
  });

  it("sends a request with the note and stores the result", async () => {
    const sent = member({ connection: conn({ outgoing: true }) });
    api.connectWith.mockResolvedValue({ status: 200, data: sent });
    renderDialog(member());

    await userEvent.type(screen.getByLabelText("Note"), "Team up?");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));

    expect(api.connectWith).toHaveBeenCalledWith("bo", "Team up?");
    expect(
      useDirectoryStore.getState().page?.members[0].connection?.outgoing,
    ).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Request sent to Bo");
    expect(confetti.fireAcceptedConfetti).not.toHaveBeenCalled();
  });

  it("celebrates when connecting to someone who already asked", async () => {
    const connected = member({
      discord: "bo.dev",
      connection: conn({ status: "accepted", outgoing: true }),
    });
    api.connectWith.mockResolvedValue({ status: 200, data: connected });
    renderDialog(member());

    await userEvent.click(screen.getByRole("button", { name: "Connect" }));

    expect(toast.success).toHaveBeenCalledWith("You're connected with Bo!");
    expect(confetti.fireAcceptedConfetti).toHaveBeenCalledOnce();
  });

  it("asks for a photo and name before connecting", () => {
    renderDialog(member(), { connectBlock: "incomplete" });
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /add a photo/i })).toHaveAttribute(
      "href",
      "/app/directory/me",
    );
  });

  it("points a hidden hacker back to the visibility switch", () => {
    renderDialog(member(), { connectBlock: "hidden" });
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /show your card in the directory/i }),
    ).toHaveAttribute("href", "/app/directory/me");
  });

  it("offers accept and decline on an incoming request, with its note", async () => {
    const connected = member({
      discord: "bo.dev",
      connection: conn({ status: "accepted" }),
    });
    api.acceptConnection.mockResolvedValue({ status: 200, data: connected });
    renderDialog(member({ connection: conn({ note: "Love your hack!" }) }));

    expect(screen.getByText(/love your hack/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(api.acceptConnection).toHaveBeenCalledWith("c1");
    expect(useDirectoryStore.getState().page?.members[0].discord).toBe(
      "bo.dev",
    );
    expect(toast.success).toHaveBeenCalledWith("You're connected with Bo!");
    expect(confetti.fireAcceptedConfetti).toHaveBeenCalledOnce();
  });

  it("does not celebrate a declined request", async () => {
    api.declineConnection.mockResolvedValue({ status: 204 });
    renderDialog(member({ connection: conn() }));

    await userEvent.click(screen.getByRole("button", { name: "Decline" }));

    expect(api.declineConnection).toHaveBeenCalledWith("c1");
    expect(confetti.fireAcceptedConfetti).not.toHaveBeenCalled();
  });

  it("shows a sent request as requested, with withdraw", () => {
    renderDialog(member({ connection: conn({ outgoing: true }) }));
    expect(screen.getByRole("button", { name: "Requested" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Withdraw request" }),
    ).toBeEnabled();
  });

  it.each([
    ["desktop", 1024],
    ["phone", 390],
  ])("closes on %s once a request is withdrawn", async (_, width) => {
    vi.stubGlobal("innerWidth", width);
    api.removeConnection.mockResolvedValue({ status: 204 });
    const onOpenChange = vi.fn();
    renderDialog(member({ connection: conn({ outgoing: true }) }), {
      onOpenChange,
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Withdraw request" }),
    );
    // Asked first, so a stray tap never withdraws it.
    expect(api.removeConnection).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Withdraw" }));

    expect(api.removeConnection).toHaveBeenCalledWith("c1");
    // It leaves as it was, not as a connect form asking for a note.
    expect(screen.queryByLabelText("Note")).not.toBeInTheDocument();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("reveals Discord and contacts once connected", () => {
    renderDialog(
      member({
        discord: "bo.dev",
        contacts: [{ type: "instagram", value: "@bo" }],
        connection: conn({ status: "accepted" }),
      }),
    );
    expect(screen.getByText("bo.dev")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /@bo/ })).toHaveAttribute(
      "href",
      "https://instagram.com/bo",
    );
    expect(
      screen.getByRole("button", { name: "Remove connection" }),
    ).toBeInTheDocument();
  });

  it("copies a phone number instead of linking it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderDialog(
      member({
        discord: "bo.dev",
        contacts: [{ type: "phone", value: "4695550100" }],
        connection: conn({ status: "accepted" }),
      }),
    );

    expect(
      screen.queryByRole("link", { name: /4695550100/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Copy Phone" }));
    expect(writeText).toHaveBeenCalledWith("4695550100");
    await userEvent.click(screen.getByRole("button", { name: "Copy Discord" }));
    expect(writeText).toHaveBeenCalledWith("bo.dev");
  });

  it("gives organizers a hide action next to connecting", () => {
    renderDialog(member(), { canModerate: true });
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hide from directory" }),
    ).toBeInTheDocument();
  });

  it("has no hide action without moderation", () => {
    renderDialog(member());
    expect(
      screen.queryByRole("button", { name: "Hide from directory" }),
    ).not.toBeInTheDocument();
  });

  it("fits a phone: skills and interests share one line, contacts are pills", async () => {
    vi.stubGlobal("innerWidth", 390);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderDialog(
      member({
        discord: "bo.dev",
        contacts: [{ type: "instagram", value: "@bo" }],
        connection: conn({ status: "accepted" }),
      }),
    );

    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "P" && el.textContent === "Skills and interests",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Strongest skills")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /@bo/ })).toHaveAttribute(
      "href",
      "https://instagram.com/bo",
    );
    await userEvent.click(screen.getByRole("button", { name: "Copy Discord" }));
    expect(writeText).toHaveBeenCalledWith("bo.dev");
  });

  it("shows a request's note behind the message button on a phone", async () => {
    vi.stubGlobal("innerWidth", 390);
    renderDialog(
      member({ connection: conn({ outgoing: true, note: "Team up?" }) }),
    );

    expect(screen.queryByText(/team up\?/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show message" }));
    expect(screen.getByText("Your message")).toBeInTheDocument();
    expect(screen.getByText(/team up\?/i)).toBeInTheDocument();
  });

  it("opens an incoming request's note on a phone", () => {
    vi.stubGlobal("innerWidth", 390);
    renderDialog(member({ connection: conn({ note: "Love your hack" }) }));

    expect(screen.getByText("Bo's message")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hide message" }),
    ).toBeInTheDocument();
  });

  it("closes on a phone tap outside the card once the exit plays", async () => {
    vi.stubGlobal("innerWidth", 390);
    const onOpenChange = vi.fn();
    renderDialog(member(), { onOpenChange });

    await userEvent.click(screen.getByRole("dialog"));
    // Only after the exit animation, so the details can slide away first.
    expect(onOpenChange).not.toHaveBeenCalled();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});
