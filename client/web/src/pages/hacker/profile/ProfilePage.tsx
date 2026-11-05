import {
  IconChevronRight,
  IconConfetti,
  IconSettings,
  IconTicket,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { AdminPortalButton } from "@/components/AdminPortalButton";
import { HackerSkeleton } from "@/components/HackerSkeleton";
import { ProfilePhotoEditor } from "@/components/ProfilePhotoEditor";
import { SponsorPortalButton } from "@/components/SponsorPortalButton";
import { getRequest } from "@/shared/lib/api";
import {
  useAcceptanceTicketStore,
  usePointsConfigStore,
  useSettingsDialogStore,
  useUserStore,
} from "@/shared/stores";
import type { Application } from "@/types";

import { ticketFor } from "../components/ticket";
import { useDirectoryStore } from "../directory/store";
import {
  AppearanceRow,
  InstallAppRow,
  PushNotificationsRow,
  ResumeRow,
  SettingsGroup,
  SignOutRow,
} from "../settings";
import { TeamInviteCards } from "../team/components/TeamInviteCards";
import { CreateTeamButton, TeamSection } from "../team/components/TeamSection";
import { useTeamStore } from "../team/store";

const PAGE_CLASS = "mx-auto max-w-2xl px-5 pt-10 pb-8 md:max-w-5xl md:px-8";

// Filled cards on the page; the light theme adds a hairline edge.
const GROUP_CLASS = "bg-surface theme-light:border theme-light:border-ink/10";

const TILE_CLASS =
  "flex min-h-[76px] flex-col items-center justify-center gap-1.5 px-1 py-2 text-center";

/** One cell of the quick strip: an icon or a value over a short label. */
function TileBody({ top, label }: { top: ReactNode; label: string }) {
  return (
    <>
      <span className="flex h-6 items-center text-xl leading-none font-light text-ink tabular-nums">
        {top}
      </span>
      <span className="max-w-full truncate text-xs font-normal text-ink">
        {label}
      </span>
    </>
  );
}

function displayName(application: Application | null): string | null {
  const responses = application?.responses ?? {};
  const first = responses["first_name"];
  const last = responses["last_name"];
  const parts = [first, last].filter(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  return parts.length > 0 ? parts.join(" ") : null;
}

function initials(name: string | null, email?: string): string {
  if (name) {
    return name
      .split(/\s+/)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }
  return (email?.[0] ?? "?").toUpperCase();
}

/** Mirrors the loaded page — photo and name, the strip, two groups. */
function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading" className={PAGE_CLASS}>
      <div className="md:flex md:items-center md:gap-8">
        <div className="flex flex-col items-center md:w-64 md:shrink-0">
          <HackerSkeleton className="size-24 rounded-full" />
          <HackerSkeleton className="mt-4 h-7 w-40" />
          <HackerSkeleton className="mt-2 h-4 w-48" />
        </div>
        <HackerSkeleton className="mt-8 h-[76px] rounded-xl md:mt-0 md:flex-1" />
      </div>
      {[1, 3].map((rows) => (
        <div key={rows} className="mt-8">
          <HackerSkeleton className="mb-2 h-4 w-24" />
          <HackerSkeleton
            className="rounded-xl"
            style={{ height: `${rows * 3.75}rem` }}
          />
        </div>
      ))}
    </div>
  );
}

export default function ProfilePage() {
  const navigate = useNavigate();
  // A code card's "Create team" lands here with the dialog open; read once,
  // then dropped from the URL so a refresh doesn't reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  const [openCreateTeam] = useState(
    () => searchParams.get("createTeam") === "1",
  );
  useEffect(() => {
    if (!searchParams.has("createTeam")) return;
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("createTeam");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);
  const teamLoaded = useTeamStore((s) => s.loaded);
  const teamData = useTeamStore((s) => s.data);
  const user = useUserStore((s) => s.user);
  const openSettings = useSettingsDialogStore((s) => s.setOpen);
  const playTicket = useAcceptanceTicketStore((s) => s.play);
  // Teams open with the directory: hackers with a confirmed RSVP. Super
  // admins see a preview they can't change.
  const teamsPreview = user?.role === "super_admin";
  const teamsOpen = useDirectoryStore(
    (s) => user?.role === "hacker" && !!s.status?.access,
  );

  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const pointsEnabled = usePointsConfigStore((s) => s.pointsEnabled);
  const pointsLoaded = usePointsConfigStore((s) => s.loaded);
  const fetchPointsConfig = usePointsConfigStore((s) => s.fetchPointsConfig);

  const [application, setApplication] = useState<Application | null>(null);
  const [applicationLoading, setApplicationLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const res = await getRequest<Application>(
        "/applications/me",
        "application",
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setApplication(res.data);
      }
      setApplicationLoading(false);
    };
    load();
    fetchPointsConfig(controller.signal);
    return () => controller.abort();
  }, [fetchPointsConfig]);

  const name = displayName(application);

  const tileIcon = "size-6 text-ink";

  // Rendering before both answers would show "Hacker", no points tile and no
  // ticket row, then pop them in.
  if (applicationLoading || !pointsLoaded) {
    return <ProfileSkeleton />;
  }

  return (
    <div className={PAGE_CLASS}>
      {/* Phones stack the photo over the strip; wider screens set them side
          by side. */}
      <div className="md:flex md:items-center md:gap-8">
        <ProfilePhotoEditor
          fallback={initials(name, user?.email)}
          className="md:w-64 md:shrink-0"
          actionClassName="h-8 w-28 px-3 text-xs"
          afterAction={
            (teamsOpen || teamsPreview) &&
            teamLoaded &&
            teamData &&
            !teamData.team ? (
              <div className="mt-2">
                <CreateTeamButton
                  preview={teamsPreview}
                  defaultOpen={openCreateTeam}
                  onCreated={() => navigate("/app/profile?editTeam=1#team")}
                />
              </div>
            ) : undefined
          }
        >
          <h1 className="truncate text-2xl font-light tracking-tight text-ink">
            {name ?? "Hacker"}
          </h1>
          {user?.email && (
            <p className="truncate text-sm font-light text-ink/65">
              {user.email}
            </p>
          )}
        </ProfilePhotoEditor>

        <nav
          aria-label="Profile shortcuts"
          className="mt-8 flex divide-x divide-ink/10 *:flex-1 md:mt-0 md:flex-1"
        >
          <Link
            to="/app/scan"
            className={`${TILE_CLASS} transition-colors hover:bg-ink/5`}
          >
            <TileBody
              top={<IconTicket className={tileIcon} strokeWidth={1.5} />}
              label="Scan"
            />
          </Link>
          {/* Hidden entirely when super admins turn the points system off */}
          {pointsEnabled && (
            <div className={TILE_CLASS}>
              <TileBody top={application?.points ?? 0} label={pointsName} />
            </div>
          )}
          {/* Assigned at check-in, so a dash until then */}
          <div className={TILE_CLASS}>
            <TileBody
              top={
                application?.meal_group ?? (
                  <span className="text-ink/40" aria-label="Not assigned yet">
                    –
                  </span>
                )
              }
              label="Group"
            />
          </div>
          <button
            type="button"
            onClick={() => openSettings(true)}
            className={`${TILE_CLASS} transition-colors hover:bg-ink/5`}
          >
            <TileBody
              top={<IconSettings className={tileIcon} strokeWidth={1.5} />}
              label="Settings"
            />
          </button>
        </nav>
      </div>

      {(teamsOpen || teamsPreview) && (
        <div className="mt-8 space-y-4">
          <TeamInviteCards />
          <TeamSection preview={teamsPreview} hideEmpty />
        </div>
      )}

      <div className="mt-8">
        <SettingsGroup title="Application" className={GROUP_CLASS}>
          <ResumeRow
            application={application}
            loading={applicationLoading}
            onApplicationChange={setApplication}
          />
          {application?.status === "accepted" && (
            <button
              type="button"
              onClick={() => playTicket(ticketFor(application))}
              className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5"
            >
              <IconConfetti
                className="size-4.5 shrink-0 text-ink"
                strokeWidth={1.5}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-normal text-ink">
                  Replay acceptance
                </span>
                <span className="block text-xs font-light text-ink/65">
                  Print your ticket again
                </span>
              </span>
              <IconChevronRight
                className="size-4 shrink-0 text-ink/65"
                strokeWidth={1.5}
              />
            </button>
          )}
        </SettingsGroup>
      </div>

      <div className="mt-6">
        <SettingsGroup title="Preferences" className={GROUP_CLASS}>
          <InstallAppRow />
          <PushNotificationsRow />
          <AppearanceRow />
        </SettingsGroup>
      </div>

      <div className="mt-6">
        <AdminPortalButton />
      </div>

      {/* Renders nothing, gap included, unless this hacker has sponsor access. */}
      <SponsorPortalButton className="mt-6" />

      <div className="mt-6">
        <SettingsGroup className={GROUP_CLASS}>
          <SignOutRow />
        </SettingsGroup>
      </div>
    </div>
  );
}
