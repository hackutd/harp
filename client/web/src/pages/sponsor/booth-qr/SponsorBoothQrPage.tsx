import { IconChevronLeft, IconDownload } from "@tabler/icons-react";
import { useEffect, useMemo } from "react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { boothQrSvg, downloadBoothQr } from "@/shared/lib/booth-qr";

import { useSponsorApplicantsStore } from "../applicants/store";

/**
 * The QR for the sponsor's booth table, full size so it can be shown on a
 * screen or downloaded to print. Hackers who scan it open the booth page.
 */
export default function SponsorBoothQrPage() {
  const config = useSponsorApplicantsStore((s) => s.config);
  const configLoading = useSponsorApplicantsStore((s) => s.configLoading);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  useEffect(() => {
    if (useSponsorApplicantsStore.getState().config) return;
    const controller = new AbortController();
    void fetchConfig(controller.signal);
    return () => controller.abort();
  }, [fetchConfig]);

  const sponsorId = config?.sponsor_id ?? "";
  const qrSrc = useMemo(
    () =>
      sponsorId
        ? `data:image/svg+xml;utf8,${encodeURIComponent(boothQrSvg(sponsorId))}`
        : "",
    [sponsorId],
  );

  return (
    <div className="mx-auto w-full max-w-2xl px-1 pt-6 pb-8">
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/sponsor"
          className="-ml-2 inline-flex h-11 items-center gap-1 rounded-full pr-3 pl-1 text-sm font-light text-ink/65 transition-colors hover:text-ink"
        >
          <IconChevronLeft className="size-5" strokeWidth={1.5} />
          Back
        </Link>
        {config?.sponsor_id && (
          <Button
            variant="ghost"
            size="icon"
            title="Download booth QR"
            aria-label="Download booth QR"
            onClick={() =>
              downloadBoothQr(config.sponsor_id, config.sponsor_name)
            }
          >
            <IconDownload className="size-5" />
          </Button>
        )}
      </div>

      {config?.sponsor_id ? (
        <div className="mt-4 flex flex-col items-center text-center">
          <h1 className="text-2xl font-light tracking-tight text-ink">
            {config.sponsor_name} booth QR
          </h1>
          <p className="mt-2 max-w-md text-sm font-light text-ink/65">
            Print this and place it at your booth. Hackers who scan it and share
            their profile show up under Booth visitors.
          </p>
          {/* White behind the code in either theme so phones can read it. */}
          <img
            src={qrSrc}
            alt={`QR code for the ${config.sponsor_name} booth`}
            className="mt-6 aspect-square w-full max-w-sm rounded-xl bg-white p-4"
          />
        </div>
      ) : configLoading || !config ? (
        <div className="mt-4 flex flex-col items-center gap-3">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="aspect-square w-full max-w-sm rounded-xl" />
        </div>
      ) : (
        // A super admin previewing has no sponsor record, so no booth.
        <p className="pt-12 text-center text-sm font-light text-ink/65">
          Only sponsors have a booth QR.
        </p>
      )}
    </div>
  );
}
