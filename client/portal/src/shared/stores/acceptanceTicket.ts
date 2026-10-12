import { create } from "zustand";

/** What an accepted hacker's ticket prints. */
export interface AcceptanceTicket {
  name: string;
  /** Short code from the application id, printed as the ticket number. */
  code: string;
}

// The acceptance ticket animation. The hacker layout renders it once; the
// first look at an accepted decision and Profile > Replay acceptance play it.
export interface AcceptanceTicketState {
  ticket: AcceptanceTicket | null;
  play: (ticket: AcceptanceTicket) => void;
  close: () => void;
}

export const useAcceptanceTicketStore = create<AcceptanceTicketState>(
  (set) => ({
    ticket: null,
    play: (ticket) => set({ ticket }),
    close: () => set({ ticket: null }),
  }),
);
