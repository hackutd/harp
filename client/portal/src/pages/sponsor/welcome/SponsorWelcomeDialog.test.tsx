import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useUserStore } from "@/shared/stores";

import { useSponsorApplicantsStore } from "../applicants/store";
import type { SponsorConfig } from "../applicants/types";
import { SponsorWelcomeDialog } from "./SponsorWelcomeDialog";

vi.mock("@/components/confetti", () => ({ fireAcceptedConfetti: vi.fn() }));
vi.mock("@/pages/hacker/dashboard/api", () => ({
  fetchHackathonConfig: vi.fn(async () => ({
    status: 200,
    data: { hackathon_name: "HackUTD" },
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
    ...overrides,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/sponsor", element: <SponsorWelcomeDialog /> },
      { path: "/sponsor/grade", element: <p>grade page</p> },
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
  it("walks a first-time sponsor into the review queue", async () => {
    const user = userEvent.setup();
    const router = renderAt("/sponsor");

    expect(await screen.findByText("Thank you, Acme!")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show me around" }));
    await user.click(screen.getByRole("button", { name: /Review here/ }));
    await user.click(screen.getByRole("button", { name: "Start reviewing" }));

    expect(router.state.location.pathname).toBe("/sponsor/grade");
    expect(router.state.location.search).toBe("?viewed=false");
    expect(localStorage.getItem("harp-sponsor-welcome:u1")).toBe("true");
  });

  it("explains the export path and lets them back out", async () => {
    const user = userEvent.setup();
    renderAt("/sponsor");

    await user.click(
      await screen.findByRole("button", { name: "Show me around" }),
    );
    await user.click(screen.getByRole("button", { name: /Export everything/ }));
    expect(screen.getByText("Download resumes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByText("How would you like to use the portal?"),
    ).toBeInTheDocument();
  });

  it("stays closed once seen", async () => {
    localStorage.setItem("harp-sponsor-welcome:u1", "true");
    renderAt("/sponsor");
    expect(screen.queryByText("Thank you, Acme!")).not.toBeInTheDocument();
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
    expect(screen.queryByText(/Shared with your whole team/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(router.state.location.search).toBe("");
  });
});
