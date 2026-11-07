import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CodePool } from "../api";
import { useCodesStore } from "../store";
import { SponsorCodeCards } from "./SponsorCodeCards";

const api = vi.hoisted(() => ({
  fetchCodes: vi.fn(),
  claimCode: vi.fn(),
  requestCode: vi.fn(),
}));
vi.mock("../api", () => api);
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}));

const lovable: CodePool = {
  sponsor_id: "lovable",
  sponsor_name: "Lovable",
  logo_url: "",
  per_team: false,
  needs_approval: false,
  title: "1 month of Lovable Pro",
  description: "",
  link_url: "",
  schema: [],
  available: true,
  code: null,
  request: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  useCodesStore.setState(useCodesStore.getInitialState(), true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe("SponsorCodeCards", () => {
  it("claims for a hacker", async () => {
    api.fetchCodes.mockResolvedValue({
      status: 200,
      data: { pools: [lovable], checked_in: true, preview: false, open: true },
    });
    api.claimCode.mockResolvedValue({
      status: 200,
      data: {
        pools: [{ ...lovable, code: "COMM-1" }],
        checked_in: true,
        preview: false,
        open: true,
      },
    });
    render(
      <MemoryRouter>
        <SponsorCodeCards />
      </MemoryRouter>,
    );

    await userEvent.click(
      await screen.findByRole("button", { name: "Get my Lovable code" }),
    );
    expect(api.claimCode).toHaveBeenCalledWith("lovable");
    expect(await screen.findByText("Yours")).toBeInTheDocument();
    expect(screen.queryByText("COMM-1")).not.toBeInTheDocument();
  });

  it("keeps super admin previews read-only", async () => {
    api.fetchCodes.mockResolvedValue({
      status: 200,
      data: { pools: [lovable], checked_in: true, preview: true, open: true },
    });
    render(
      <MemoryRouter>
        <SponsorCodeCards />
      </MemoryRouter>,
    );

    const button = await screen.findByRole("button", {
      name: "Get my Lovable code",
    });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(api.claimCode).not.toHaveBeenCalled();
    expect(api.requestCode).not.toHaveBeenCalled();
    expect(screen.getByText("Preview")).toBeInTheDocument();
  });

  it("says codes are available when hacking starts until they open", async () => {
    api.fetchCodes.mockResolvedValue({
      status: 200,
      data: { pools: [lovable], checked_in: true, preview: false, open: false },
    });
    render(
      <MemoryRouter>
        <SponsorCodeCards />
      </MemoryRouter>,
    );

    const button = await screen.findByRole("button", {
      name: "Available when hacking starts",
    });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(api.claimCode).not.toHaveBeenCalled();
    expect(screen.getByText("Soon")).toBeInTheDocument();
  });

  it("still shows a code the hacker already has while closed", async () => {
    api.fetchCodes.mockResolvedValue({
      status: 200,
      data: {
        pools: [{ ...lovable, code: "COMM-1" }],
        checked_in: true,
        preview: false,
        open: false,
      },
    });
    render(
      <MemoryRouter>
        <SponsorCodeCards />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Yours")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Available when hacking starts" }),
    ).not.toBeInTheDocument();
  });
});
