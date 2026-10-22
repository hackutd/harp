import { useEffect, useState } from "react";

import {
  fetchContactEmail,
  fetchFromName,
  fetchHackathonName,
} from "@/pages/superadmin/settings/api";

/** What an email's blank From name and Reply-to fall back to when sent. */
export interface SenderDefaults {
  from_name: string;
  reply_to: string;
}

export function useSenderDefaults(): SenderDefaults {
  const [defaults, setDefaults] = useState<SenderDefaults>({
    from_name: "",
    reply_to: "",
  });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      fetchFromName(signal),
      fetchHackathonName(signal),
      fetchContactEmail(signal),
    ]).then(([fromName, hackathonName, contactEmail]) => {
      if (signal.aborted) return;
      setDefaults({
        // shortcut: ignores the EMAIL_FROM_NAME env default, which only applies before onboarding sets a name.
        from_name: fromName.data?.name || hackathonName.data?.name || "",
        reply_to: contactEmail.data?.email || "",
      });
    });
    return () => controller.abort();
  }, []);

  return defaults;
}
