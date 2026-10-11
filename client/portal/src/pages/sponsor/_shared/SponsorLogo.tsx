import { useState } from "react";

import { HarpMark } from "@/components/HarpMark";
import { cn } from "@/shared/lib/utils";

interface SponsorLogoProps {
  sponsorId: string;
  className?: string;
}

/**
 * The sponsor's uploaded logo; renders nothing when they have none. A super
 * admin previewing has no sponsor, so they see the HARP mark instead.
 */
export function SponsorLogo({ sponsorId, className }: SponsorLogoProps) {
  const [failed, setFailed] = useState(false);
  if (!sponsorId) {
    return <HarpMark className={cn("block aspect-square", className)} />;
  }
  if (failed) return null;

  return (
    <img
      // Keyless public route, so it works straight in an <img>.
      src={`/v1/public/sponsors/${encodeURIComponent(sponsorId)}/logo`}
      alt=""
      onError={() => setFailed(true)}
      className={cn("object-contain", className)}
    />
  );
}
