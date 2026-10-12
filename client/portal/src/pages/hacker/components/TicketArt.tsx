import ticketSrc from "@/assets/ticket.webp";
import wordmarkSrc from "@/assets/zero-day-wordmark-ticket.webp";

import { DESTINATION } from "./ticket";

/**
 * The printed ticket. Sized in cqw, so the parent must be an inline-size
 * container (.ticket-paper, or Tailwind's @container) and `relative`.
 */
export function TicketArt({
  name,
  code,
  date,
}: {
  name: string;
  code: string;
  date: string | null;
}) {
  return (
    <>
      <img src={ticketSrc} alt="" className="block w-full" />
      {/* The body, left of the notches; the stub keeps its ADMIT ONE. */}
      <div className="absolute inset-y-[3%] left-[2%] right-[35%] flex flex-col justify-center gap-[3cqw] bg-gradient-to-r from-black/30 via-black/15 to-transparent py-[4cqw] pr-[3cqw] pl-[5cqw] text-white">
        {/* Cropped to the lettering so it fits the title's line. */}
        <img
          src={wordmarkSrc}
          alt="HackUTD's Zero Day"
          className="w-[50cqw] max-w-full"
        />
        <p className="font-elevon text-[2.2cqw] font-normal text-white/80">
          Admitted hacker
        </p>
        <p className="line-clamp-2 font-hypik text-[5.5cqw] leading-[1.05] [overflow-wrap:anywhere]">
          {name}
        </p>
        <dl className="grid grid-cols-[auto_auto] justify-start gap-x-[9cqw] gap-y-[2.5cqw] whitespace-nowrap">
          {date && (
            <div>
              <dt className="font-elevon text-[2cqw] font-normal text-white/70">
                Date
              </dt>
              <dd className="font-elevon text-[3.4cqw] font-medium">{date}</dd>
            </div>
          )}
          <div>
            <dt className="font-elevon text-[2cqw] font-normal text-white/70">
              Ticket
            </dt>
            <dd className="font-elevon text-[3.4cqw] font-medium">
              No. {code}
            </dd>
          </div>
          {/* Too long for a column; spans both and wraps. */}
          <div className="col-span-2 whitespace-normal">
            <dt className="font-elevon text-[2cqw] font-normal text-white/70">
              Destination
            </dt>
            <dd className="font-elevon text-[2.8cqw] leading-tight font-medium">
              {DESTINATION}
            </dd>
          </div>
        </dl>
      </div>
    </>
  );
}
