import { create } from "zustand";

// The "switch to the sponsor portal" dialog, offered to a hacker whose email
// was granted sponsor access after they signed up (User.sponsorAccess). The
// hacker layout renders it once and opens it at sign-in; the Profile page's
// Sponsor Portal row reopens it. Declining is remembered per grant in this
// browser, so the hacker is not asked again unless access is granted afresh.
const DECLINED_KEY = "sponsor-offer-declined-v1";

// Storage can be unavailable (Safari private mode, blocked cookies). Failing
// to read means "not declined yet"; failing to write means the dialog simply
// comes back on the next load.
function readDeclined(): string | null {
  try {
    return localStorage.getItem(DECLINED_KEY);
  } catch {
    return null;
  }
}

export interface SponsorOfferDialogState {
  open: boolean;
  /** The access entry the hacker declined here; it is not offered again. */
  declinedId: string | null;
  setOpen: (open: boolean) => void;
  decline: (accessId: string) => void;
}

export const useSponsorOfferDialogStore = create<SponsorOfferDialogState>(
  (set) => ({
    open: false,
    declinedId: readDeclined(),
    setOpen: (open) => set({ open }),
    decline: (accessId) => {
      try {
        localStorage.setItem(DECLINED_KEY, accessId);
      } catch {
        // Ignored — see above.
      }
      set({ open: false, declinedId: accessId });
    },
  }),
);
