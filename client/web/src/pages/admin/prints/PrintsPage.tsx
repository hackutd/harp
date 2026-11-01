import { useSearchParams } from "react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUserStore } from "@/shared/stores";

import { PrintersTab } from "./components/PrintersTab";
import { PrintFormTab } from "./components/PrintFormTab";
import { QueueTab } from "./components/QueueTab";

type Tab = "queue" | "printers" | "form";

export default function PrintsPage() {
  const isSuperAdmin = useUserStore((s) => s.user?.role === "super_admin");
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as Tab | null;
  const tab: Tab =
    requested === "printers" || (requested === "form" && isSuperAdmin)
      ? requested
      : "queue";

  return (
    <Tabs
      value={tab}
      onValueChange={(t) => setParams({ tab: t }, { replace: true })}
      className="flex min-h-0 flex-1 flex-col gap-3"
    >
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">3D prints</h1>
        <TabsList>
          <TabsTrigger value="queue" className="font-light">
            Queue
          </TabsTrigger>
          <TabsTrigger value="printers" className="font-light">
            Printers
          </TabsTrigger>
          {isSuperAdmin && (
            <TabsTrigger value="form" className="font-light">
              Print form
            </TabsTrigger>
          )}
        </TabsList>
      </div>
      <TabsContent value="queue" className="flex min-h-0 flex-1 flex-col">
        <QueueTab />
      </TabsContent>
      <TabsContent value="printers" className="flex min-h-0 flex-1 flex-col">
        <PrintersTab />
      </TabsContent>
      {isSuperAdmin && (
        <TabsContent value="form" className="flex min-h-0 flex-1 flex-col">
          <PrintFormTab />
        </TabsContent>
      )}
    </Tabs>
  );
}
