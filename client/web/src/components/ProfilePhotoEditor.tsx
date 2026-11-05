import { IconCamera, IconLoader2 } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/shared/lib/utils";
import { useProfilePhoto } from "@/shared/photo";

import { PhotoCropDialog } from "./PhotoCropDialog";

interface ProfilePhotoEditorProps {
  /** Shown when there is no photo at all, e.g. initials. */
  fallback: string;
  /** Content under the photo (name, email). */
  children?: ReactNode;
  className?: string;
  actionClassName?: string;
  afterAction?: ReactNode;
}

// The user's one photo, edited on the Profile page. The sidebar shows the
// same photo, so changing it here changes it everywhere. Switching back to
// the Google photo is offered here and in Settings (PhotoSourceRow).
export function ProfilePhotoEditor({
  fallback,
  children,
  className,
  actionClassName,
  afterAction,
}: ProfilePhotoEditorProps) {
  const { photoUrl, custom, googleUrl, busy, upload, remove } =
    useProfilePhoto();
  const [framing, setFraming] = useState(false);

  return (
    <div className={cn("flex flex-col items-center text-center", className)}>
      <button
        type="button"
        onClick={() => setFraming(true)}
        disabled={busy}
        aria-label={photoUrl ? "Change photo" : "Add photo"}
        className="group relative shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ice/50 focus-visible:outline-none disabled:cursor-wait"
      >
        <Avatar className="size-24 border border-ink/15">
          {photoUrl && (
            <AvatarImage
              src={photoUrl}
              alt="Your photo"
              referrerPolicy="no-referrer"
              className="object-cover"
            />
          )}
          <AvatarFallback className="bg-ice/15 text-2xl font-light text-ice">
            {fallback}
          </AvatarFallback>
        </Avatar>
        <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border border-ink/15 bg-surface text-ink/85 transition-colors group-hover:text-ink">
          {busy ? (
            <IconLoader2 className="size-4 animate-spin" />
          ) : (
            <IconCamera className="size-4" strokeWidth={1.75} />
          )}
        </span>
      </button>
      {framing && (
        <PhotoCropDialog
          onClose={() => setFraming(false)}
          currentUrl={photoUrl}
          fallback={fallback}
          busy={busy}
          onSave={upload}
          onUseGoogle={custom && googleUrl ? remove : undefined}
        />
      )}

      <div className="mt-4 w-full min-w-0">{children}</div>

      <button
        type="button"
        disabled={busy}
        onClick={() => setFraming(true)}
        className={cn(
          "mt-4 h-11 rounded-full border border-ink/15 px-6 text-sm font-normal text-ink transition-colors hover:bg-surface-2 active:scale-[0.98] disabled:opacity-50",
          actionClassName,
        )}
      >
        {photoUrl ? "Edit photo" : "Add photo"}
      </button>
      {afterAction}
    </div>
  );
}
