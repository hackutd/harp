import harpMark from "@/assets/harp-mark.png";
import { cn } from "@/shared/lib/utils";

/** The Harp mark, masked so it takes the ink colour: black on light, white on dark. */
export function HarpMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("shrink-0 bg-ink", className)}
      style={{
        maskImage: `url(${harpMark})`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
    />
  );
}
