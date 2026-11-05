import type { ReactNode } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/shared/hooks";

interface DetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}

/** A request's full story, opened from its card: bottom on phones, right on desktop. */
export function DetailSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: DetailSheetProps) {
  const isMobile = useIsMobile();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={
          isMobile
            ? "max-h-[90svh] overflow-y-auto rounded-t-xl p-5 pb-8"
            : "w-full overflow-y-auto p-6 sm:max-w-md"
        }
      >
        <SheetTitle className="truncate pr-8 text-xl font-light tracking-tight">
          {title}
        </SheetTitle>
        <SheetDescription className="text-sm font-light text-ink/65">
          {description}
        </SheetDescription>
        <div className="mt-2">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
