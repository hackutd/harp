import { IconPhoto } from "@tabler/icons-react";

import { GoogleIcon } from "@/shared/lib/hacker-link-brand-icons";
import { useProfilePhoto } from "@/shared/photo";

/**
 * Where the profile photo comes from, with a way back to the Google picture
 * (or, without one, to no photo). Hidden when there is no photo at all; the
 * Profile page is where one is added or framed.
 */
export function PhotoSourceRow() {
  const { custom, googleUrl, busy, remove } = useProfilePhoto();

  if (!custom && !googleUrl) return null;

  return (
    <div className="flex min-h-15 items-center justify-between gap-3 px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <IconPhoto className="size-4.5 shrink-0 text-ink" strokeWidth={1.5} />
        <div className="min-w-0">
          <p className="text-sm font-normal text-ink">Profile photo</p>
          <p className="text-xs font-light text-ink/65">
            {custom ? "Your uploaded photo" : "Your Google profile photo"}
          </p>
        </div>
      </div>
      {custom && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-xs font-normal text-ink transition-colors hover:bg-surface-2 disabled:opacity-50"
        >
          {googleUrl && <GoogleIcon className="size-3.5" />}
          {googleUrl ? "Use Google photo" : "Remove photo"}
        </button>
      )}
    </div>
  );
}
