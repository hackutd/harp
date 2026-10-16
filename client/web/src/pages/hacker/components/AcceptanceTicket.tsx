import { IconBrandLinkedinFilled, IconDownload } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import readerSrc from "@/assets/ticket-reader.webp";
import { fireAcceptedConfetti, PARTY_COLORS } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAcceptanceTicketStore } from "@/shared/stores";

import { fetchHackathonConfig } from "../dashboard/api";
import {
  downloadTicketImage,
  isTouchDevice,
  linkedInShareURL,
  type PreparedTicket,
  prepareTicket,
  shareTicketImage,
} from "./shareTicket";
import { ticketDate } from "./ticket";
import { TicketArt } from "./TicketArt";

// After the print button, when the ticket lifts off the reader (.ticket-slot's
// delay in index.css).
const CONFETTI_AT_MS = 3500;

/**
 * The acceptance ticket: pressing the reader's button prints the hacker's
 * ticket, which lifts to centre stage as the confetti fires. Rendered once by the hacker layout
 * and opened through useAcceptanceTicketStore. The choreography is CSS
 * (.ticket-* in index.css).
 */
export function AcceptanceTicketDialog() {
  const ticket = useAcceptanceTicketStore((s) => s.ticket);
  const close = useAcceptanceTicketStore((s) => s.close);
  const navigate = useNavigate();
  const [date, setDate] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const paperRef = useRef<HTMLDivElement>(null);
  // Keyed to the ticket so a new one starts unprinted without a reset effect.
  const [printedTicket, setPrintedTicket] = useState<typeof ticket>(null);
  const printing = ticket !== null && printedTicket === ticket;
  const preparedRef = useRef<PreparedTicket | null>(null);

  useEffect(() => {
    if (!ticket) return;
    const controller = new AbortController();
    fetchHackathonConfig(controller.signal).then((res) => {
      if (res.status === 200 && res.data) {
        setDate(ticketDate(res.data.start_date, res.data.end_date));
      }
    });
    return () => controller.abort();
  }, [ticket]);

  useEffect(() => {
    if (!printing) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(
      () => void fireAcceptedConfetti(PARTY_COLORS),
      CONFETTI_AT_MS,
    );
    return () => clearTimeout(timer);
  }, [printing]);

  // Snapshot and upload as soon as the ticket is on screen (the buttons show
  // 4.3s after the print button), so they only have to hand the result on.
  useEffect(() => {
    preparedRef.current = null;
    if (!ticket || !date || !paperRef.current) return;
    preparedRef.current = prepareTicket(paperRef.current);
  }, [ticket, date]);

  function prepared(): PreparedTicket | null {
    if (!paperRef.current) return null;
    return (preparedRef.current ??= prepareTicket(paperRef.current));
  }

  async function shareOnLinkedIn() {
    const share = prepared();
    if (!share) return;
    // On a phone the share sheet takes the image itself (see isTouchDevice).
    // Elsewhere the tab is opened now, inside the click, or the popup blocker
    // eats it after the upload's await.
    const touch = isTouchDevice();
    const tab = touch ? null : window.open("about:blank", "_blank");
    setSharing(true);
    try {
      if (touch && (await shareTicketImage(await share.image()))) return;
      const url = linkedInShareURL(await share.shareURL());
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch (err) {
      tab?.close();
      toast.error(
        err instanceof Error ? err.message : "Couldn't share your ticket",
      );
    } finally {
      setSharing(false);
    }
  }

  async function downloadTicket() {
    const share = prepared();
    if (!share) return;
    setDownloading(true);
    try {
      downloadTicketImage(await share.download());
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Couldn't save your ticket",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Dialog open={ticket !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="ticket-dialog flex w-auto max-w-none flex-col items-center gap-6 border-0 bg-transparent p-0 shadow-none sm:max-w-none"
      >
        <DialogTitle className="sr-only">You&apos;re accepted</DialogTitle>
        <DialogDescription className="sr-only">
          Your ticket{ticket ? ` for ${ticket.name}` : ""}.
        </DialogDescription>
        {ticket && (
          <>
            <div className="ticket-stage" data-printing={printing || undefined}>
              <div className="ticket-machine">
                <img src={readerSrc} alt="" className="ticket-reader" />
                <div className="ticket-screen" aria-hidden>
                  <span className="ticket-screen-ready">Press to print</span>
                  <span className="ticket-screen-verifying">Verifying…</span>
                  <span className="ticket-screen-granted">Access granted</span>
                </div>
                <button
                  type="button"
                  aria-label="Print your ticket"
                  disabled={printing}
                  onClick={() => setPrintedTicket(ticket)}
                  className="ticket-button"
                />
              </div>
              <div className="ticket-slot">
                <div ref={paperRef} className="ticket-paper">
                  <TicketArt
                    name={ticket.name}
                    code={ticket.code}
                    date={date}
                  />
                </div>
              </div>
            </div>
            <div className="ticket-caption flex flex-col items-center gap-2">
              <Button
                onClick={() => {
                  close();
                  navigate(ticket.walkIn ? "/app/scan" : "/app/rsvp");
                }}
                className="h-11 rounded-full bg-[#00ffa8] px-8 font-elevon text-sm font-medium text-[#04211b] shadow-[0_0_24px_rgb(0_255_168/0.45)] hover:bg-[#0bd99a]"
              >
                {ticket.walkIn ? "Open my QR code" : "RSVP to confirm"}
              </Button>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  onClick={() => void shareOnLinkedIn()}
                  disabled={sharing}
                  className="h-10 rounded-full px-6 font-elevon text-sm font-medium text-white hover:bg-white/10 hover:text-white"
                >
                  <IconBrandLinkedinFilled className="size-5" />
                  {sharing ? "Preparing your ticket…" : "Share on LinkedIn"}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label="Download your ticket"
                  title="Download your ticket"
                  onClick={() => void downloadTicket()}
                  loading={downloading}
                  className="rounded-full text-white hover:bg-white/10 hover:text-white"
                >
                  <IconDownload className="size-5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
