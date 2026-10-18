import {
  IconChevronLeft,
  IconCircleCheck,
  IconExternalLink,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";
import { safeExternalURL } from "@/shared/lib/external-url";
import { useUserStore } from "@/shared/stores";

import { fetchDirectory, fetchDirectoryBooth, setBoothShared } from "./api";
import { Polaroid } from "./components/Polaroid";
import type { DirectoryBooth, DirectoryMember } from "./types";
import { useDirectoryBase } from "./utils";

/**
 * A sponsor's booth, opened from the QR at their table: who they are, their
 * team in the directory, and (for hackers) a toggle to share their profile
 * and resume with them.
 */
export default function BoothPage() {
  const { sponsorId = "" } = useParams();
  const navigate = useNavigate();
  const base = useDirectoryBase();
  const isHacker = useUserStore((s) => s.user?.role === "hacker");

  const [booth, setBooth] = useState<DirectoryBooth | null>(null);
  const websiteURL = safeExternalURL(booth?.website_url);
  const [failed, setFailed] = useState(false);
  const [team, setTeam] = useState<DirectoryMember[]>([]);
  const [logoFailed, setLogoFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchDirectoryBooth(sponsorId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status !== 200 || !res.data) {
        setFailed(true);
        return;
      }
      const found = res.data;
      setBooth(found);
      void fetchDirectory(
        {
          offset: 0,
          limit: 40,
          seed: "",
          query: "",
          interests: [],
          paces: [],
          teammates: [],
          roles: ["sponsor"],
          companies: [found.name],
          tab: "all",
        },
        controller.signal,
      ).then((dir) => {
        if (!controller.signal.aborted && dir.data) setTeam(dir.data.members);
      });
    });
    return () => controller.abort();
  }, [sponsorId]);

  const handleShare = async (shared: boolean) => {
    setSaving(true);
    const res = await setBoothShared(sponsorId, shared);
    setSaving(false);
    if (res.status === 200 && res.data) setBooth(res.data);
    // Shares need a check-in, so a photo of the QR can't share from home.
    else if (res.status === 403)
      errorAlert(res, "Check in at the event before sharing your profile");
    else errorAlert(res);
  };

  return (
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:flex md:items-start md:gap-2 md:px-8 md:pt-6">
      {/* Beside the content on web, like the other back buttons; labelled on phones. */}
      <Link
        to={base}
        aria-label="Back to the directory"
        className="-ml-2 inline-flex h-11 shrink-0 items-center gap-1 rounded-full pr-3 pl-1 text-sm font-light text-ink/65 transition-colors hover:text-ink md:mt-4 md:-ml-3 md:size-9 md:justify-center md:p-0 md:text-ink 2xl:-ml-10"
      >
        <IconChevronLeft className="size-5" strokeWidth={1.5} />
        <span className="md:hidden">Directory</span>
      </Link>

      <div className="min-w-0 flex-1">
        {failed ? (
          <p className="pt-12 text-center text-sm font-light text-ink/65">
            This booth code doesn&apos;t match a sponsor.
          </p>
        ) : !booth ? (
          <div className="mt-4 space-y-3">
            <Skeleton className="size-20 rounded-xl" />
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-4">
              {!logoFailed && (
                <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink/10 bg-white p-2">
                  <img
                    // Keyless public route, so it works straight in an <img>.
                    src={`/v1/public/sponsors/${encodeURIComponent(booth.id)}/logo`}
                    alt=""
                    onError={() => setLogoFailed(true)}
                    className="max-h-full max-w-full object-contain"
                  />
                </span>
              )}
              <div className="min-w-0">
                <h1 className="text-2xl font-light tracking-tight text-ink">
                  {booth.name}
                </h1>
                {websiteURL && (
                  <a
                    href={websiteURL}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-sm font-light text-ink/65 hover:text-ink"
                  >
                    Website
                    <IconExternalLink className="size-4" strokeWidth={1.5} />
                  </a>
                )}
              </div>
            </div>
            {booth.description && (
              <p className="mt-4 text-sm font-light whitespace-pre-line text-ink/85">
                {booth.description}
              </p>
            )}

            {isHacker && (
              <div className="mt-6 rounded-xl border border-ink/10 bg-surface p-5">
                {booth.shared ? (
                  <>
                    <p className="flex items-center gap-2 text-base font-normal text-ink">
                      <IconCircleCheck
                        className="size-5 text-emerald-400"
                        strokeWidth={1.5}
                      />
                      Shared with {booth.name}
                    </p>
                    <p className="mt-1 text-sm font-light text-ink/65">
                      They can see your application and resume.
                    </p>
                    <Button
                      variant="outline"
                      disabled={saving}
                      onClick={() => void handleShare(false)}
                      className="mt-4 h-11 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
                    >
                      Stop sharing
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-base font-normal text-ink">
                      Share your profile
                    </p>
                    <p className="mt-1 text-sm font-light text-ink/65">
                      {booth.name} will see your application and resume, even if
                      you didn&apos;t opt in to sponsor sharing when you
                      applied.
                    </p>
                    <Button
                      disabled={saving}
                      onClick={() => void handleShare(true)}
                      className="mt-4 h-11 rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
                    >
                      Share my profile
                    </Button>
                  </>
                )}
              </div>
            )}

            {team.length > 0 && (
              <>
                <h2 className="mt-8 text-xl font-light tracking-tight text-ink">
                  Meet the team
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3">
                  {team.map((m) => (
                    <button
                      key={m.user_id}
                      type="button"
                      onClick={() =>
                        navigate(
                          `${base}?user=${encodeURIComponent(m.user_id)}`,
                        )
                      }
                      className="text-left focus-visible:outline-none"
                    >
                      <Polaroid member={m} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
