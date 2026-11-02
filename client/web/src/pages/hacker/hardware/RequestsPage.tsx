import { IconChevronLeft, IconCpu, IconPrinter } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";
import type { PrintJob } from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { cancelHardwareRequest } from "./api";
import { DeskCorner } from "./components/DeskCorner";
import { DetailSheet } from "./components/DetailSheet";
import { RequestCard, RequestDetails } from "./components/RequestCard";
import { SearchFilters } from "./components/SearchFilters";
import { cancelPrintJob } from "./prints/api";
import { PrintDetails, PrintJobCard } from "./prints/components/PrintJobCard";
import { PrintRequestSheet } from "./prints/components/PrintRequestSheet";
import { ITEM_GRID } from "./styles";
import { useCart } from "./useCart";
import { useHardwareDesk } from "./useHardwareDesk";
import {
  activeEntries,
  type DeskEntry,
  entryId,
  type EntryPhase,
  entryPhase,
  matchesEntry,
  pastEntries,
  PHASE_LABELS,
  printTitle,
  requestTitle,
} from "./utils";

// The catalog's columns, every row as tall as the group's tallest card.
const REQUEST_GRID = `${ITEM_GRID} auto-rows-fr`;
const PHASES: EntryPhase[] = ["action", "active", "done"];

/**
 * Every hardware request and 3D print the team is on, as cards grouped by
 * what's waiting on them; a card opens its details. ?request or ?print opens
 * that one's details, so notifications land on it.
 */
export default function RequestsPage() {
  const [params, setParams] = useSearchParams();
  const userEmail = useUserStore((s) => s.user?.email ?? "");
  const { cart, setCart, trimCart } = useCart();
  const [cartOpen, setCartOpen] = useState(false);
  const desk = useHardwareDesk(trimCart);
  const { hardware, prints, loading, setPrints, reloadHardware, reloadPrints } =
    desk;

  const [query, setQuery] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [phases, setPhases] = useState<string[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [fixing, setFixing] = useState<PrintJob | null>(null);

  const requests = useMemo(() => hardware?.requests ?? [], [hardware]);
  const jobs = useMemo(() => prints?.jobs ?? [], [prints]);
  const items = hardware?.items ?? [];
  // Holds lapse and prints come off between refreshes; regroup as they do.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const entries = [
    ...activeEntries(requests, jobs, now),
    ...pastEntries(requests, jobs),
  ];
  const shown = entries.filter(
    (e) =>
      (types.length === 0 || types.includes(e.kind)) &&
      (phases.length === 0 || phases.includes(entryPhase(e, now))) &&
      matchesEntry(e, query, now),
  );
  const groups = PHASES.map(
    (phase) =>
      [phase, shown.filter((e) => entryPhase(e, now) === phase)] as const,
  ).filter(([, list]) => list.length > 0);

  // The open card lives in the URL, so a notification's link opens it.
  const openId = params.get("request") ?? params.get("print");
  const openEntry = entries.find((e) => entryId(e) === openId) ?? null;
  const setOpen = (entry: DeskEntry | null) =>
    setParams(
      entry
        ? { [entry.kind === "hardware" ? "request" : "print"]: entryId(entry) }
        : {},
      { replace: true },
    );
  const startFix = (job: PrintJob) => {
    setOpen(null);
    setFixing(job);
  };

  const cancelRequest = async (id: string) => {
    setCancellingId(id);
    const res = await cancelHardwareRequest(id);
    setCancellingId(null);
    if (res.status === 200) {
      toast.success("Request cancelled");
      void reloadHardware();
    } else {
      errorAlert(res);
      // The desk got there first: show the request where it is now.
      if (res.status === 409) void reloadHardware();
    }
  };

  const cancelPrint = async (id: string) => {
    setCancellingId(id);
    const res = await cancelPrintJob(id);
    setCancellingId(null);
    if (res.status === 200) toast.success("Print cancelled");
    else errorAlert(res);
    // Either way the queue moved: show where things are now.
    void reloadPrints();
  };

  const renderCard = (entry: DeskEntry) =>
    entry.kind === "hardware" ? (
      <RequestCard
        key={entry.request.id}
        request={entry.request}
        items={items}
        onOpen={() => setOpen(entry)}
      />
    ) : (
      <PrintJobCard
        key={entry.job.id}
        job={entry.job}
        onOpen={() => setOpen(entry)}
        onFix={startFix}
      />
    );

  return (
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-none md:px-8 md:pt-6">
      {/* Leave room for the three buttons pinned to the corner. */}
      <div className="flex items-center gap-3 pr-36">
        {/* The bare chevron the application page uses, nudging left on hover. */}
        <Link
          to="/app/hardware"
          aria-label="Back to hardware"
          className="-ml-3 flex size-9 shrink-0 items-center justify-center rounded-full text-ink transition-transform hover:-translate-x-1"
        >
          <IconChevronLeft className="size-5" strokeWidth={1.75} />
        </Link>
        <h1 className="text-2xl font-light tracking-tight text-ink">
          Your requests
        </h1>
      </div>
      <DeskCorner
        desk={desk}
        cart={cart}
        onCartChange={setCart}
        cartOpen={cartOpen}
        onCartOpenChange={setCartOpen}
      />

      <section className="mt-6">
        <SearchFilters
          query={query}
          onQueryChange={setQuery}
          placeholder="Search requests"
          frosted
          groups={[
            {
              label: "Type",
              options: [
                { value: "hardware", label: "Hardware", icon: IconCpu },
                { value: "print", label: "3D prints", icon: IconPrinter },
              ],
              picked: types,
              onChange: setTypes,
            },
            {
              label: "Status",
              options: PHASES.map((p) => ({
                value: p,
                label: PHASE_LABELS[p],
              })),
              picked: phases,
              onChange: setPhases,
            },
          ]}
        />

        {loading ? (
          <div className={cn("mt-8", REQUEST_GRID)}>
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-96 w-full rounded-none" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="pt-12 text-center text-sm font-light text-ink/65">
            No requests yet.{" "}
            <Link to="/app/hardware" className="text-ink underline">
              Browse hardware
            </Link>{" "}
            or send a 3D print to get started.
          </p>
        ) : groups.length === 0 ? (
          <p className="pt-12 text-center text-sm font-light text-ink/65">
            Nothing matches that search.
          </p>
        ) : (
          groups.map(([phase, list]) => (
            <div key={phase} className="mt-8 border-t border-ink/10 pt-6">
              <h2 className="mb-4 text-base font-normal text-ink">
                {PHASE_LABELS[phase]}{" "}
                <span className="font-light text-ink/55">{list.length}</span>
              </h2>
              <div className={REQUEST_GRID}>{list.map(renderCard)}</div>
            </div>
          ))
        )}
      </section>

      <DetailSheet
        open={openEntry !== null}
        onOpenChange={(open) => !open && setOpen(null)}
        title={
          openEntry?.kind === "hardware"
            ? requestTitle(openEntry.request)
            : openEntry
              ? printTitle(openEntry.job)
              : ""
        }
        description={
          openEntry?.kind === "print"
            ? "3D print · picked up at ECSW 1.160 - Workshop"
            : "Hardware · picked up and returned at the hardware desk"
        }
      >
        {openEntry?.kind === "hardware" && (
          <RequestDetails
            request={openEntry.request}
            cancelling={cancellingId === openEntry.request.id}
            onCancel={cancelRequest}
          />
        )}
        {openEntry?.kind === "print" && (
          <PrintDetails
            job={openEntry.job}
            cancelling={cancellingId === openEntry.job.id}
            onCancel={cancelPrint}
            onFix={startFix}
          />
        )}
      </DetailSheet>

      {prints && (
        <PrintRequestSheet
          key={fixing?.id ?? "none"}
          open={fixing !== null}
          onOpenChange={(open) => !open && setFixing(null)}
          page={prints}
          userEmail={userEmail}
          suggestedTeam={[]}
          fixing={fixing}
          onSaved={(job) => {
            setFixing(null);
            setPrints((p) =>
              p
                ? {
                    ...p,
                    jobs: [job, ...p.jobs.filter((j) => j.id !== job.id)],
                  }
                : p,
            );
            void reloadPrints();
          }}
        />
      )}
    </div>
  );
}
