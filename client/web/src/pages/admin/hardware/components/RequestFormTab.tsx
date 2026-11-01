import { useEffect } from "react";

import { FormSchemaTab } from "@/pages/admin/_shared";

import { useHardwareFormStore } from "../formStore";
import { useHardwareStore } from "../store";

/** Super admins only: the request form's questions and whether it's open. */
export function RequestFormTab() {
  const requestsOpen = useHardwareStore((s) => s.requestsOpen);
  const setRequestsOpen = useHardwareStore((s) => s.setRequestsOpen);
  const fetchRequests = useHardwareStore((s) => s.fetchRequests);

  // Whether requests are open rides along with the request list.
  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal, true);
    return () => controller.abort();
  }, [fetchRequests]);

  return (
    <FormSchemaTab
      store={useHardwareFormStore}
      open={requestsOpen}
      onOpenChange={(open) => void setRequestsOpen(open)}
      openLabel="Accept hardware requests"
      openDescription="Checked-in hackers can only send requests while this is on. They can browse the catalog either way."
      systemBlock="hardware_request"
      editorDescription="The questions a team answers when asking for hardware, shown to organizers when they decide. The item picker and team emails are always part of the form."
      saveTitle="Save the hardware request form?"
    />
  );
}
