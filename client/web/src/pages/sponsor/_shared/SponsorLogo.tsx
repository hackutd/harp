import { useEffect, useRef, useState } from "react";

import sky from "@/assets/sky.webp";
import { HarpMark } from "@/components/HarpMark";
import { cn } from "@/shared/lib/utils";

interface SponsorLogoProps {
  sponsorId: string;
  className?: string;
  /**
   * Fills the logo's square (the parent, which must be `relative isolate
   * overflow-hidden`) with faded night sky, and a soft light that follows the
   * pointer across it.
   */
  glow?: boolean;
}

/**
 * The sponsor's uploaded logo; renders nothing when they have none. A super
 * admin previewing has no sponsor, so they see the HARP mark instead.
 */
export function SponsorLogo({ sponsorId, className, glow }: SponsorLogoProps) {
  const [failed, setFailed] = useState(false);
  const glowRef = useRef<HTMLSpanElement>(null);

  // The light follows the pointer anywhere in the logo's square (the parent
  // element), clamped to the square. It moves through CSS
  // variables and a data attribute, so tracking never re-renders.
  useEffect(() => {
    const wrapper = glowRef.current;
    const section = wrapper?.parentElement;
    if (!wrapper || !section) return;
    const layer = wrapper.firstElementChild as HTMLElement;
    const move = (e: PointerEvent) => {
      const box = layer.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - box.left, 0), box.width);
      const y = Math.min(Math.max(e.clientY - box.top, 0), box.height);
      wrapper.style.setProperty("--glow-x", `${x}px`);
      wrapper.style.setProperty("--glow-y", `${y}px`);
      wrapper.dataset.pointer = "";
    };
    const leave = () => delete wrapper.dataset.pointer;
    section.addEventListener("pointermove", move);
    section.addEventListener("pointerleave", leave);
    return () => {
      section.removeEventListener("pointermove", move);
      section.removeEventListener("pointerleave", leave);
    };
  }, [glow, failed, sponsorId]);

  if (!sponsorId) {
    return <HarpMark className={cn("block aspect-square", className)} />;
  }
  if (failed) return null;

  const logo = (
    <img
      // Keyless public route, so it works straight in an <img>.
      src={`/v1/public/sponsors/${encodeURIComponent(sponsorId)}/logo`}
      alt=""
      onError={() => setFailed(true)}
      className={cn("object-contain", className)}
    />
  );
  if (!glow) return logo;
  // The logo's square, filled and clipped by the parent: black, then a faded
  // close-up of the sign-in sky (mirrored like SkyBackdrop, zoomed on the
  // moon ~37% across once mirrored and the lit clouds below it) that
  // brightens while the pointer is in the square, then a soft light that
  // follows the pointer. The wrapper is not positioned, so all three fill
  // the parent.
  const layer =
    "pointer-events-none absolute inset-0 -z-10 transition-opacity duration-300 motion-reduce:transition-none";
  return (
    <span ref={glowRef} className="group/logo inline-flex">
      <span aria-hidden className={cn(layer, "bg-black")} />
      <span
        aria-hidden
        style={{ backgroundImage: `url(${sky})` }}
        className={cn(
          layer,
          "-scale-x-100 bg-[length:180%_auto] bg-[position:60%_5%] bg-no-repeat opacity-55 group-data-pointer/logo:opacity-90",
        )}
      />
      <span
        aria-hidden
        className={cn(
          layer,
          "bg-[radial-gradient(circle_170px_at_var(--glow-x,50%)_var(--glow-y,50%),rgb(255_255_255/0.45),rgb(255_255_255/0.14)_60%,transparent)] opacity-0 group-data-pointer/logo:opacity-100",
        )}
      />
      {logo}
    </span>
  );
}
