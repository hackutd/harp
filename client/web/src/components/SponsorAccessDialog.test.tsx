import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSponsorOfferDialogStore, useUserStore } from "@/shared/stores";
import type { User } from "@/types";

import { SponsorAccessDialog } from "./SponsorAccessDialog";
import { SponsorAccessPromptHost } from "./SponsorAccessPromptHost";
import { SponsorPortalButton } from "./SponsorPortalButton";

const offer = {
  id: "access-1",
  sponsorName: "Acme",
  expiresAt: "2026-12-01T05:59:59Z",
};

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

const switchToSponsor = vi.fn();

function setUser(u: User | null) {
  useUserStore.setState(
    { ...useUserStore.getInitialState(), user: u, switchToSponsor },
    true,
  );
}

beforeEach(() => {
  localStorage.clear();
  useSponsorOfferDialogStore.setState(
    { ...useSponsorOfferDialogStore.getInitialState(), declinedId: null },
    true,
  );
});

describe("SponsorAccessPromptHost", () => {
  it("opens the offer for a hacker with sponsor access", () => {
    setUser(user({ sponsorAccess: offer }));
    render(<SponsorAccessPromptHost />);

    expect(
      screen.getByRole("dialog", { name: "Recruiting for Acme?" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/until November 30/)).toBeInTheDocument();
  });

  it("stays quiet for a grant the hacker already declined", () => {
    useSponsorOfferDialogStore.getState().decline("access-1");
    setUser(user({ sponsorAccess: offer }));
    render(<SponsorAccessPromptHost />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers a fresh grant even after an older one was declined", () => {
    useSponsorOfferDialogStore.getState().decline("access-0");
    setUser(user({ sponsorAccess: offer }));
    render(<SponsorAccessPromptHost />);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders nothing without an offer", () => {
    setUser(user());
    const { container } = render(<SponsorAccessPromptHost />);

    expect(container).toBeEmptyDOMElement();
    expect(useSponsorOfferDialogStore.getState().open).toBe(false);
  });
});

describe("SponsorAccessDialog", () => {
  it("switches on confirm and leaves the offer open until it resolves", async () => {
    const userEv = userEvent.setup();
    let resolve: (value: boolean) => void = () => {};
    switchToSponsor.mockReturnValue(new Promise<boolean>((r) => (resolve = r)));
    setUser(user({ sponsorAccess: offer }));
    useSponsorOfferDialogStore.getState().setOpen(true);
    render(<SponsorAccessDialog />);

    await userEv.click(
      screen.getByRole("button", { name: "Switch to sponsor portal" }),
    );

    expect(switchToSponsor).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Stay as hacker" }),
    ).toBeDisabled();
    expect(useSponsorOfferDialogStore.getState().declinedId).toBeNull();

    resolve(true);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Stay as hacker" }),
      ).toBeEnabled(),
    );
  });

  it("declining closes the dialog and remembers this grant", async () => {
    const userEv = userEvent.setup();
    setUser(user({ sponsorAccess: offer }));
    useSponsorOfferDialogStore.getState().setOpen(true);
    render(<SponsorAccessDialog />);

    await userEv.click(screen.getByRole("button", { name: "Stay as hacker" }));

    expect(switchToSponsor).not.toHaveBeenCalled();
    expect(useSponsorOfferDialogStore.getState()).toMatchObject({
      open: false,
      declinedId: "access-1",
    });
  });

  it("closing with Escape also counts as declining", async () => {
    const userEv = userEvent.setup();
    setUser(user({ sponsorAccess: offer }));
    useSponsorOfferDialogStore.getState().setOpen(true);
    render(<SponsorAccessDialog />);

    await userEv.keyboard("{Escape}");

    expect(useSponsorOfferDialogStore.getState().declinedId).toBe("access-1");
  });
});

describe("SponsorPortalButton", () => {
  it("reopens the offer from the Profile page", async () => {
    const userEv = userEvent.setup();
    setUser(user({ sponsorAccess: offer }));
    render(<SponsorPortalButton />);

    await userEv.click(screen.getByRole("button", { name: /Sponsor Portal/ }));

    expect(screen.getByText("Switch to recruit for Acme")).toBeInTheDocument();
    expect(useSponsorOfferDialogStore.getState().open).toBe(true);
  });

  it("is hidden for hackers without sponsor access", () => {
    setUser(user());
    const { container } = render(<SponsorPortalButton />);
    expect(container).toBeEmptyDOMElement();
  });
});
