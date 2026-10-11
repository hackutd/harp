import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSettingsDialogStore, useUserStore } from "@/shared/stores";
import type { User } from "@/types";

import { UserSettingsDialog } from "./UserSettingsDialog";

const api = vi.hoisted(() => ({
  getRequest: vi.fn(),
  patchRequest: vi.fn(),
  errorAlert: vi.fn(),
}));
vi.mock("@/shared/lib/api", () => api);

function user(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "hacker@test.com",
    role: "hacker",
    theme: "dark",
    createdAt: "2026-10-01T15:00:00Z",
    updatedAt: "2026-10-01T15:00:00Z",
    ...overrides,
  };
}

function renderDialog() {
  return render(
    <MemoryRouter>
      <UserSettingsDialog />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useUserStore.setState(
    { ...useUserStore.getInitialState(), user: user() },
    true,
  );
  useSettingsDialogStore.setState({ open: false });
  api.getRequest.mockResolvedValue({
    status: 200,
    data: { terms_url: "", privacy_policy_url: "", contact_email: "" },
  });
});

describe("UserSettingsDialog", () => {
  it("stays closed until opened", () => {
    renderDialog();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.getRequest).not.toHaveBeenCalled();
  });

  it("links the legal documents the event has configured", async () => {
    api.getRequest.mockResolvedValue({
      status: 200,
      data: {
        terms_url: "https://example.com/terms",
        privacy_policy_url: "",
        contact_email: "hello@example.com",
      },
    });
    useSettingsDialogStore.setState({ open: true });
    renderDialog();

    expect(
      await screen.findByRole("link", { name: "Terms of Service" }),
    ).toHaveAttribute("href", "https://example.com/terms");
    expect(
      screen.queryByRole("link", { name: "Privacy Policy" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Contact organizers/ }),
    ).toHaveAttribute("href", "mailto:hello@example.com");
  });

  it("hides the legal section when nothing is configured", async () => {
    useSettingsDialogStore.setState({ open: true });
    renderDialog();

    await vi.waitFor(() => expect(api.getRequest).toHaveBeenCalled());
    expect(screen.queryByText("Legal")).not.toBeInTheDocument();
  });

  it("shows the account and help rows when opened", () => {
    useSettingsDialogStore.setState({ open: true });
    renderDialog();

    expect(
      screen.getByRole("dialog", { name: "Settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete account" }),
    ).toBeInTheDocument();
    expect(screen.getByText("hacker@test.com")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "FAQ" })).toHaveAttribute(
      "href",
      "/app/faq",
    );
    expect(screen.queryByText("Back to Zero Day")).not.toBeInTheDocument();
  });

  it("leaves out the hacker FAQ for sponsors", () => {
    useUserStore.setState({ user: user({ role: "sponsor" }) });
    useSettingsDialogStore.setState({ open: true });

    renderDialog();

    expect(screen.queryByRole("link", { name: "FAQ" })).not.toBeInTheDocument();
  });
});
