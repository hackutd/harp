import { useCallback, useEffect, useState } from "react";

import { errorAlert } from "@/shared/lib/api";

import { fetchSponsorApplicant } from "../api";
import type { SponsorApplicant } from "../types";

export function useSponsorApplicantDetail(applicantId: string | null) {
  const [detail, setDetail] = useState<SponsorApplicant | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!applicantId) return;
    const controller = new AbortController();

    (async () => {
      setLoading(true);
      setDetail(null);
      setError(null);
      const res = await fetchSponsorApplicant(applicantId, controller.signal);
      if (controller.signal.aborted) return;

      if (res.status === 200 && res.data) {
        setDetail(res.data.applicant);
      } else {
        setError(res.error || "Unable to load this applicant.");
        errorAlert(res);
      }
      setLoading(false);
    })();

    return () => controller.abort();
  }, [applicantId]);

  const clear = useCallback(() => {
    setDetail(null);
    setError(null);
  }, []);

  return { detail, loading, error, clear };
}
