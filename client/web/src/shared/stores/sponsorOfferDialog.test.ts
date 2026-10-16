import { beforeEach, describe, expect, it } from "vitest";

import { useSponsorOfferDialogStore } from "./sponsorOfferDialog";

beforeEach(() => {
  localStorage.clear();
  useSponsorOfferDialogStore.setState(
    { ...useSponsorOfferDialogStore.getInitialState(), declinedId: null },
    true,
  );
});

describe("useSponsorOfferDialogStore", () => {
  it("opens and closes", () => {
    useSponsorOfferDialogStore.getState().setOpen(true);
    expect(useSponsorOfferDialogStore.getState().open).toBe(true);
    useSponsorOfferDialogStore.getState().setOpen(false);
    expect(useSponsorOfferDialogStore.getState().open).toBe(false);
  });

  it("declining closes the dialog and remembers the grant across loads", () => {
    useSponsorOfferDialogStore.getState().setOpen(true);

    useSponsorOfferDialogStore.getState().decline("access-1");

    expect(useSponsorOfferDialogStore.getState()).toMatchObject({
      open: false,
      declinedId: "access-1",
    });
    expect(localStorage.getItem("sponsor-offer-declined-v1")).toBe("access-1");
  });

  it("a later grant replaces the remembered one", () => {
    useSponsorOfferDialogStore.getState().decline("access-1");
    useSponsorOfferDialogStore.getState().decline("access-2");
    expect(useSponsorOfferDialogStore.getState().declinedId).toBe("access-2");
  });
});
