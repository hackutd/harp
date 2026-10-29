import { IconChevronLeft, IconSearch } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";
import {
  categoryIcon,
  groupByCategory,
  type HardwareItem,
  type HardwareRequest,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";
import type { ApiResponse } from "@/types";

import { cancelHardwareRequest, fetchHardwarePage } from "./api";
import { ItemCard } from "./components/ItemCard";
import { RequestCard } from "./components/RequestCard";
import { RequestSheet } from "./components/RequestSheet";
import type { Cart, HardwarePageData } from "./types";
import {
  cartCount,
  filterItems,
  isActiveRequest,
  pruneCart,
  setCartQuantity,
} from "./utils";

export default function HardwarePage() {
  const navigate = useNavigate();
  const userEmail = useUserStore((s) => s.user?.email ?? "");
  const [data, setData] = useState<HardwarePageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const applyPage = useCallback(
    (res: ApiResponse<HardwarePageData>) => {
      if (res.status === 200 && res.data) {
        const page = res.data;
        // A refresh on returning to the tab mustn't hand the open request
        // form a new schema object, which would wipe half-typed answers.
        setData((prev) =>
          prev && JSON.stringify(prev.schema) === JSON.stringify(page.schema)
            ? { ...page, schema: prev.schema }
            : page,
        );
        setCart((c) => pruneCart(c, page.items));
      } else if (res.status === 403) {
        // Not RSVPed: the tab isn't theirs yet.
        navigate("/app", { replace: true });
        return;
      } else {
        errorAlert(res);
      }
      setLoading(false);
    },
    [navigate],
  );
  const load = useCallback(
    () => fetchHardwarePage().then(applyPage),
    [applyPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchHardwarePage(controller.signal).then((res) => {
      if (!controller.signal.aborted) applyPage(res);
    });
    return () => controller.abort();
  }, [applyPage]);

  // Stock and holds move while the phone is in a pocket; catch up on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const categories = useMemo(
    () => groupByCategory(items).map(([c]) => c),
    [items],
  );
  const groups = useMemo(
    () => groupByCategory(filterItems(items, query, category)),
    [items, query, category],
  );
  const requests = data?.requests ?? [];
  const active = requests.filter(isActiveRequest);
  const past = requests.filter((r) => !isActiveRequest(r));
  const canRequest = !!data?.requests_open && !!data.checked_in;
  const picked = cartCount(cart);

  const handleQuantity = useCallback((item: HardwareItem, quantity: number) => {
    setCart((c) => setCartQuantity(c, item, quantity));
  }, []);

  const handleSubmitted = (request: HardwareRequest) => {
    setSheetOpen(false);
    setCart({});
    setData((d) => (d ? { ...d, requests: [request, ...d.requests] } : d));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    const res = await cancelHardwareRequest(id);
    setCancellingId(null);
    if (res.status === 200) {
      toast.success("Request cancelled");
      void load();
    } else {
      errorAlert(res);
    }
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 px-5 pt-4 pb-8 md:max-w-5xl md:flex-row md:items-start md:gap-2 md:px-8 md:pt-6">
      <button
        type="button"
        onClick={() => navigate("/app")}
        aria-label="Back"
        className="-ml-3 flex size-9 shrink-0 items-center justify-center rounded-full text-ink transition-transform hover:-translate-x-1 2xl:-ml-10"
      >
        <IconChevronLeft className="size-5" strokeWidth={1.75} />
      </button>

      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-light tracking-tight text-ink">
          Hardware
        </h1>
        <p className="mt-1 text-sm font-light text-ink/65">
          Borrow parts for your project. Approved requests are held for an hour
          at the hardware desk, and one teammate leaves a driver&apos;s license
          while you have them.
        </p>

        {loading ? (
          <div className="mt-6 grid gap-3 md:grid-cols-2">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))}
          </div>
        ) : !data ? null : (
          <>
            {!canRequest && (
              <p className="mt-5 rounded-xl border border-ink/10 p-4 text-sm font-light text-ink/85">
                {!data.requests_open
                  ? "Hardware requests open during hacking. Look around in the meantime."
                  : "Check in at the event to request hardware."}
              </p>
            )}

            {active.length > 0 && (
              <section className="mt-6">
                <h2 className="mb-3 text-sm font-medium text-ink/65">
                  Your team&apos;s requests
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {active.map((r) => (
                    <RequestCard
                      key={r.id}
                      request={r}
                      cancelling={cancellingId === r.id}
                      onCancel={handleCancel}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="mt-8">
              <div className="relative">
                <IconSearch
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
                  strokeWidth={1.75}
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search hardware"
                  aria-label="Search hardware"
                  className="h-11 rounded-full pl-10"
                />
              </div>

              {categories.length > 1 && (
                <div
                  className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0"
                  role="group"
                  aria-label="Categories"
                >
                  {[null, ...categories].map((c) => (
                    <button
                      key={c ?? "all"}
                      type="button"
                      aria-pressed={category === c}
                      onClick={() => setCategory(c)}
                      className={cn(
                        "h-11 shrink-0 rounded-full border px-4 text-sm font-light transition-colors",
                        category === c
                          ? "border-ice/30 bg-ice/10 text-ice"
                          : "border-ink/10 text-ink/65 hover:text-ink",
                      )}
                    >
                      {c ?? "All"}
                    </button>
                  ))}
                </div>
              )}

              {items.length === 0 ? (
                <p className="pt-12 text-center text-sm font-light text-ink/65">
                  No hardware listed yet. Check back soon.
                </p>
              ) : groups.length === 0 ? (
                <p className="pt-12 text-center text-sm font-light text-ink/65">
                  Nothing matches that search.
                </p>
              ) : (
                groups.map(([name, groupItems]) => {
                  const Icon = categoryIcon(name);
                  return (
                    <div key={name} className="mt-8">
                      <h2 className="mb-3 flex items-center gap-2 text-base font-normal text-ink">
                        <Icon className="size-5 text-ink" strokeWidth={1.5} />
                        {name}
                      </h2>
                      <div className="grid gap-3 md:grid-cols-2">
                        {groupItems.map((item) => (
                          <ItemCard
                            key={item.id}
                            item={item}
                            quantity={cart[item.id] ?? 0}
                            canRequest={canRequest}
                            onChange={handleQuantity}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </section>

            {past.length > 0 && (
              <section className="mt-10">
                <h2 className="mb-3 text-sm font-medium text-ink/65">
                  Earlier requests
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {past.map((r) => (
                    <RequestCard
                      key={r.id}
                      request={r}
                      cancelling={false}
                      onCancel={handleCancel}
                    />
                  ))}
                </div>
              </section>
            )}

            {picked > 0 && (
              <div className="sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] z-20 mt-6 md:bottom-6">
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="h-12 w-full rounded-full bg-tide text-sm font-normal text-white transition-colors hover:bg-tide-hover active:scale-[0.98]"
                >
                  Request {picked} {picked === 1 ? "item" : "items"}
                </button>
              </div>
            )}

            <RequestSheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              items={items}
              cart={cart}
              onCartChange={setCart}
              schema={data.schema}
              maxTeamSize={data.max_team_size}
              userEmail={userEmail}
              onSubmitted={handleSubmitted}
            />
          </>
        )}
      </div>
    </div>
  );
}
