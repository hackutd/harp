import {
  IconClipboardList,
  IconPrinter,
  IconShoppingCart,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { PrinterStrip } from "../prints/components/PrinterStrip";
import { PrintRequestSheet } from "../prints/components/PrintRequestSheet";
import { printerSummary } from "../prints/utils";
import { CORNER_BUTTON, COUNT_BADGE } from "../styles";
import type { Cart } from "../types";
import type { useHardwareDesk } from "../useHardwareDesk";
import {
  activeEntries,
  cartCount,
  entryId,
  hardwareBlockedReason,
  hardwareLimitReason,
  lastTeam,
  setCartQuantity,
} from "../utils";
import { CartSheet } from "./CartSheet";
import { RequestSheet } from "./RequestSheet";

const REQUESTS_PATH = "/app/hardware/requests";

interface DeskCornerProps {
  desk: ReturnType<typeof useHardwareDesk>;
  cart: Cart;
  onCartChange: React.Dispatch<React.SetStateAction<Cart>>;
  /** Lifted so the catalog can open the cart too. */
  cartOpen: boolean;
  onCartOpenChange: (open: boolean) => void;
}

/**
 * The three buttons pinned to the corner of the hardware pages (the team's
 * requests, sending a 3D print, and the cart) with the sheets they open.
 */
export function DeskCorner({
  desk,
  cart,
  onCartChange,
  cartOpen,
  onCartOpenChange,
}: DeskCornerProps) {
  const navigate = useNavigate();
  const userEmail = useUserStore((s) => s.user?.email ?? "");
  const { hardware, prints, loading, setHardware, setPrints, reloadPrints } =
    desk;

  const [requestSheetOpen, setRequestSheetOpen] = useState(false);
  const [printSheetOpen, setPrintSheetOpen] = useState(false);

  const requests = useMemo(() => hardware?.requests ?? [], [hardware]);
  const jobs = useMemo(() => prints?.jobs ?? [], [prints]);
  const activeCount = activeEntries(requests, jobs).length;
  // The printers running the team's prints, marked as theirs.
  const myPrinters = new Set(
    jobs.flatMap((j) =>
      j.status === "printing" && j.printer_id ? [j.printer_id] : [],
    ),
  );
  const suggestedTeam = useMemo(
    () => lastTeam(requests, jobs, userEmail),
    [requests, jobs, userEmail],
  );
  const cartUnits = cartCount(cart);
  const blockedReason =
    hardwareBlockedReason(hardware) ?? hardwareLimitReason(hardware);

  return (
    <>
      <div className="fixed top-4 right-5 z-30 flex items-center gap-2 md:top-6 md:right-8">
        <Tooltip>
          <TooltipTrigger asChild>
            <NavLink
              to={REQUESTS_PATH}
              aria-label="Your team's requests"
              className={cn(CORNER_BUTTON, "aria-[current=page]:bg-ink/10")}
            >
              <IconClipboardList
                className="size-[1.125rem]"
                strokeWidth={1.5}
              />
              {activeCount > 0 && (
                <span aria-hidden="true" className={COUNT_BADGE}>
                  {activeCount}
                </span>
              )}
            </NavLink>
          </TooltipTrigger>
          <TooltipContent side="bottom">Your requests</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setPrintSheetOpen(true)}
              aria-label="Send a 3D print"
              disabled={loading || !prints}
              className={CORNER_BUTTON}
            >
              <IconPrinter className="size-[1.125rem]" strokeWidth={1.5} />
            </button>
          </TooltipTrigger>
          {/* Use standard tooltip colors with light text and printer artwork. */}
          <TooltipContent
            side="bottom"
            align="end"
            className="w-80 max-w-[calc(100vw-2rem)] border border-ink/10 p-3 text-white shadow-xl [&_*]:text-white"
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="shrink-0 text-xs font-normal">3D Printers</p>
              {prints && (
                <p className="text-right text-[11px] font-light">
                  {printerSummary(prints.printers)}
                </p>
              )}
            </div>
            {prints ? (
              <PrinterStrip
                printers={prints.printers}
                mine={myPrinters}
                artTheme="dark"
                compact
              />
            ) : (
              <p className="text-xs font-light text-ink/65">
                Loading printers…
              </p>
            )}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onCartOpenChange(true)}
              aria-label={`Cart, ${cartUnits} ${cartUnits === 1 ? "item" : "items"}`}
              disabled={loading || !hardware}
              className={CORNER_BUTTON}
            >
              <IconShoppingCart className="size-[1.125rem]" strokeWidth={1.5} />
              {cartUnits > 0 && (
                <span className={COUNT_BADGE}>{cartUnits}</span>
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Your cart</TooltipContent>
        </Tooltip>
      </div>

      {hardware && (
        <CartSheet
          open={cartOpen}
          onOpenChange={onCartOpenChange}
          blockedReason={blockedReason}
          items={hardware.items}
          cart={cart}
          onChange={(item, quantity) =>
            onCartChange((c) => setCartQuantity(c, item, quantity))
          }
          onClear={() => onCartChange({})}
          onRequest={() => {
            onCartOpenChange(false);
            setRequestSheetOpen(true);
          }}
          requests={requests}
          onOpenOrder={(entry) => {
            onCartOpenChange(false);
            navigate(`${REQUESTS_PATH}?request=${entryId(entry)}`);
          }}
        />
      )}

      {hardware && (
        <RequestSheet
          open={requestSheetOpen}
          onOpenChange={setRequestSheetOpen}
          items={hardware.items}
          cart={cart}
          onCartChange={onCartChange}
          blockedReason={blockedReason}
          schema={hardware.schema}
          maxTeamSize={hardware.max_team_size}
          maxOpenRequests={hardware.max_open_requests}
          userEmail={userEmail}
          suggestedTeam={suggestedTeam}
          onSubmitted={(request) => {
            setRequestSheetOpen(false);
            onCartChange({});
            setHardware((d) =>
              d ? { ...d, requests: [request, ...d.requests] } : d,
            );
          }}
        />
      )}

      {prints && (
        <PrintRequestSheet
          open={printSheetOpen}
          onOpenChange={setPrintSheetOpen}
          page={prints}
          userEmail={userEmail}
          suggestedTeam={suggestedTeam}
          fixing={null}
          onSaved={(job) => {
            setPrintSheetOpen(false);
            setPrints((p) => (p ? { ...p, jobs: [job, ...p.jobs] } : p));
            void reloadPrints();
          }}
        />
      )}
    </>
  );
}
