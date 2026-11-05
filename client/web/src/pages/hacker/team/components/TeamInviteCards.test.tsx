import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MyTeamResponse, TeamInvite } from "@/shared/lib/teams";

import { useTeamStore } from "../store";
import { TeamInviteCards } from "./TeamInviteCards";

const api = vi.hoisted(() => ({
  fetchMyTeam: vi.fn(),
  acceptInvite: vi.fn(),
  declineInvite: vi.fn(),
}));
vi.mock("../api", () => api);
const codesApi = vi.hoisted(() => ({
  fetchCodes: vi.fn(),
  claimCode: vi.fn(),
  requestCode: vi.fn(),
}));
vi.mock("../../codes/api", () => codesApi);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function invite(overrides: Partial<TeamInvite> = {}): TeamInvite {
  return {
    id: "inv-1",
    team_id: "team-1",
    team_name: "Byte Me",
    team_size: 2,
    invitee_id: "me",
    invitee_email: "me@test.com",
    invitee_first_name: "Me",
    invitee_last_name: null,
    inviter_email: "ada@test.com",
    inviter_first_name: "Ada",
    created_at: "",
    ...overrides,
  };
}

function response(overrides: Partial<MyTeamResponse> = {}): MyTeamResponse {
  return { team: null, invites: [], max_team_size: 4, ...overrides };
}

beforeEach(() => {
  useTeamStore.setState(useTeamStore.getInitialState(), true);
  codesApi.fetchCodes.mockResolvedValue({
    status: 200,
    data: { pools: [], checked_in: true, preview: false },
  });
});

describe("TeamInviteCards", () => {
  it("renders nothing without invites", async () => {
    api.fetchMyTeam.mockResolvedValue({ status: 200, data: response() });
    const { container } = render(<TeamInviteCards />);
    await vi.waitFor(() => expect(useTeamStore.getState().loaded).toBe(true));
    expect(container).toBeEmptyDOMElement();
  });

  it("joins the team and swaps in the answer", async () => {
    api.fetchMyTeam.mockResolvedValue({
      status: 200,
      data: response({ invites: [invite()] }),
    });
    api.acceptInvite.mockResolvedValue({
      status: 200,
      data: response({
        team: {
          id: "team-1",
          name: "Byte Me",
          photo_url: null,
          members: [],
          invites: [],
          created_at: "",
        },
      }),
    });
    render(<TeamInviteCards />);

    expect(await screen.findByText("Join Byte Me")).toBeInTheDocument();
    expect(screen.getByText(/Ada invited you/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join team" }));

    expect(api.acceptInvite).toHaveBeenCalledWith("inv-1");
    expect(useTeamStore.getState().data?.team?.name).toBe("Byte Me");
    expect(screen.queryByText("Join Byte Me")).not.toBeInTheDocument();
    // The new team's sponsor codes replace the old ones.
    await vi.waitFor(() => expect(codesApi.fetchCodes).toHaveBeenCalled());
  });

  it("warns that joining leaves the current team", async () => {
    api.fetchMyTeam.mockResolvedValue({
      status: 200,
      data: response({
        invites: [invite()],
        team: {
          id: "solo",
          name: "Me Alone",
          photo_url: null,
          members: [
            {
              user_id: "me",
              email: "me@test.com",
              first_name: "Me",
              last_name: null,
              checked_in: false,
            },
          ],
          invites: [],
          created_at: "",
        },
      }),
    });
    render(<TeamInviteCards />);
    expect(
      await screen.findByText(/moves you off Me Alone, which is then deleted/),
    ).toBeInTheDocument();
  });
});
