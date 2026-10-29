import { useEffect } from "react";
import { useSearchParams } from "react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUserStore } from "@/shared/stores";

import { InventoryTab } from "./components/InventoryTab";
import { RequestFormTab } from "./components/RequestFormTab";
import { RequestsTab } from "./components/RequestsTab";
import { useHardwareStore } from "./store";

type Tab = "requests" | "inventory" | "form";

export default function HardwarePage() {
  const isSuperAdmin = useUserStore((s) => s.user?.role === "super_admin");
  const fetchItems = useHardwareStore((s) => s.fetchItems);
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as Tab | null;
  const tab: Tab =
    requested === "inventory" || (requested === "form" && isSuperAdmin)
      ? requested
      : "requests";

  // Every tab needs stock: the queue to show what's free, the dialogs to cap
  // quantities.
  useEffect(() => {
    const controller = new AbortController();
    void fetchItems(controller.signal);
    return () => controller.abort();
  }, [fetchItems]);

  return (
    <Tabs
      value={tab}
      onValueChange={(t) => setParams({ tab: t }, { replace: true })}
      className="flex min-h-0 flex-1 flex-col gap-3"
    >
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">Hardware</h1>
        <TabsList>
          <TabsTrigger value="requests" className="font-light">
            Requests
          </TabsTrigger>
          <TabsTrigger value="inventory" className="font-light">
            Inventory
          </TabsTrigger>
          {isSuperAdmin && (
            <TabsTrigger value="form" className="font-light">
              Request form
            </TabsTrigger>
          )}
        </TabsList>
      </div>
      <TabsContent value="requests" className="flex min-h-0 flex-1 flex-col">
        <RequestsTab />
      </TabsContent>
      <TabsContent value="inventory" className="flex min-h-0 flex-1 flex-col">
        <InventoryTab />
      </TabsContent>
      {isSuperAdmin && (
        <TabsContent value="form" className="flex min-h-0 flex-1 flex-col">
          <RequestFormTab />
        </TabsContent>
      )}
    </Tabs>
  );
}
