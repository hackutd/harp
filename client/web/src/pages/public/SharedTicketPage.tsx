import { IconArrowRight } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router";

import { SkyBackdrop } from "@/components/SkyBackdrop";
import { Button } from "@/components/ui/button";

import {
  DESTINATION,
  ticketCode,
  ticketDate,
} from "../hacker/components/ticket";
import { TicketArt } from "../hacker/components/TicketArt";
import { fetchSharedTicket } from "./api";
import type { SharedTicket } from "./types";

// shortcut: fixed event name (the setting still reads the old edition), read
// it from the hackathon config once that's updated.
const HACKATHON = "HackUTD Zero Day";

/**
 * Where a hacker's shared ticket link (/t/{id}, cmd/api/share_ticket.go)
 * lands people: the ticket they posted and a way to apply themselves.
 */
export default function SharedTicketPage() {
  const { id = "" } = useParams();
  const [ticket, setTicket] = useState<SharedTicket | null>(null);
  const [dead, setDead] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchSharedTicket(id, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) setTicket(res.data);
      else setDead(true);
    });
    return () => controller.abort();
  }, [id]);

  // A link that no longer shows an acceptance goes to the portal, as before.
  if (dead) return <Navigate to="/" replace />;

  const date = ticket && ticketDate(ticket.start_date, ticket.end_date);

  return (
    <main className="zero-login relative isolate min-h-svh overflow-hidden bg-black text-white">
      <SkyBackdrop />

      {ticket && (
        <div className="relative z-10 mx-auto flex min-h-svh w-full max-w-3xl items-center justify-center px-4 py-16 sm:px-8">
          <section className="flex w-full flex-col items-center border border-white/15 bg-white/[0.06] px-5 py-8 text-center backdrop-blur-xl sm:px-10 sm:py-10">
            <h1 className="font-elevon text-[clamp(1.25rem,4.5vw,2.25rem)] leading-[1.05] font-medium tracking-[-0.02em]">
              {ticket.first_name}&apos;s been admitted to {HACKATHON}
            </h1>

            <div className="relative @container mt-10 w-full text-left drop-shadow-[0_0_24px_rgb(0_255_168/0.3)]">
              <TicketArt name={ticket.name} code={ticketCode(id)} date={date} />
            </div>

            <Button
              asChild
              className="group mt-10 h-12 rounded-full bg-[#00c584] px-8 font-elevon text-base font-medium text-white shadow-[0_0_24px_rgb(0_255_168/0.45)] hover:bg-[#00ab72]"
            >
              <Link to="/">
                Apply on Harp
                <IconArrowRight className="size-5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
              </Link>
            </Button>

            <p className="mt-5 font-elevon text-sm text-white/70">
              {date ? `${date} · ` : ""}
              {DESTINATION}
            </p>
          </section>
        </div>
      )}
    </main>
  );
}
