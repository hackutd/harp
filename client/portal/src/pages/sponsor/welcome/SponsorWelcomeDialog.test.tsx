import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fireAcceptedConfetti } from "@/components/confetti";
import { useUserStore } from "@/shared/stores";

import { useSponsorApplicantsStore } from "../applicants/store";
import type { SponsorConfig } from "../applicants/types";
import { SponsorWelcomeDialog } from "./SponsorWelcomeDialog";

vi.mock("@/components/confetti", () => ({
  fireAcceptedConfetti: vi.fn(),
  PARTY_COLORS: ["#fff"],
}));
vi.mock("@/pages/hacker/dashboard/api", () => ({
  fetchHackathonConfig: vi.fn(async () => ({
    status: 200,
    data: { hackathon_name: "HackUTD", contact_email: "hello@hackutd.co" },
  })),
}));
vi.mock("../_shared/SponsorLogo", () => ({ SponsorLogo: () => null }));

function config(overrides: Partial<SponsorConfig> = {}): SponsorConfig {
  return {
    sponsor_name: "Acme",
    sponsor_id: "s1",
    sponsor_tier: "Gold",
    expires_at: null,
    access_email: "",
    access_domain: "acme.com",
    consent_configured: true,
    fields: [],
    priority_deadline: null,
    interest_configured: false,
    onsite_interviews: false,
    zip_part_size: 200,
    ...overrides,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      // Mounted in the layout, like SponsorLayout, so it outlives navigation.
      {
        path: "/sponsor",
        element: (
          <>
            <SponsorWelcomeDialog />
            <Outlet />
          </>
        ),
        children: [
          { index: true, element: <div data-tour="filters">filters</div> },
          { path: "profile", element: <p>profile</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  useUserStore.setState({
    user: {
      id: "u1",
      email: "r@acme.com",
      role: "sponsor",
      theme: "dark",
      createdAt: "",
      updatedAt: "",
    },
  });
  useSponsorApplicantsStore.setState({ config: config() });
});

describe("SponsorWelcomeDialog", () => {
  it("thanks a first-time sponsor once", async () => {
    renderAt("/sponsor");

    expect(await screen.findByText("Thank you, Acme!")).toBeInTheDocument();
    expect(screen.getByText("@acme.com")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "hello@hackutd.co" }),
    ).toHaveAttribute("href", "mailto:hello@hackutd.co");
    expect(localStorage.getItem("harp-sponsor-welcome:u1")).toBe("true");
  });

  it("tells a sponsor whether they may interview on site", async () => {
    renderAt("/sponsor");
    expect(
      await screen.findByText(/aren't part of your sponsorship/),
    ).toBeInTheDocument();
  });

  it("invites a Title, Platinum or special-offer sponsor to interview on site", async () => {
    useSponsorApplicantsStore.setState({
      config: config({ sponsor_tier: "Platinum", onsite_interviews: true }),
    });
    renderAt("/sponsor");
    expect(
      await screen.findByText(/As a Platinum sponsor, you can interview/),
    ).toBeInTheDocument();
  });

  it("tours the applicants page from Show me around", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        return this.matches("[data-tour]")
          ? new DOMRect(10, 10, 100, 20)
          : new DOMRect();
      },
    );
    Element.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();
    const router = renderAt("/sponsor/profile?welcome");

    await user.click(
      await screen.findByRole("button", { name: "Show me around" }),
    );

    expect(router.state.location.pathname).toBe("/sponsor");
    expect(
      await screen.findByRole("dialog", { name: "Filter and search" }),
    ).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("stays closed once seen", async () => {
    localStorage.setItem("harp-sponsor-welcome:u1", "true");
    renderAt("/sponsor");
    expect(screen.queryByText("Thank you, Acme!")).not.toBeInTheDocument();
  });

  it("celebrates again when replayed", async () => {
    localStorage.setItem("harp-sponsor-welcome:u1", "true");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.mocked(fireAcceptedConfetti).mockClear();

    renderAt("/sponsor?welcome");

    expect(await screen.findByText("Thank you, Acme!")).toBeInTheDocument();
    expect(fireAcceptedConfetti).toHaveBeenCalledOnce();
  });

  it("replays for a super admin preview, without the access details", async () => {
    useSponsorApplicantsStore.setState({
      config: config({ sponsor_name: "", sponsor_id: "", access_domain: "" }),
    });
    const user = userEvent.setup();
    const router = renderAt("/sponsor?welcome");

    expect(
      await screen.findByText("Welcome to the sponsor portal"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/can sign in/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(router.state.location.search).toBe("");
  });
});
