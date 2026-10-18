import { IconChevronRight, IconHelp, IconSettings } from "@tabler/icons-react";
import { type ReactNode, useEffect } from "react";
import { Link } from "react-router";

import { ProfilePhotoEditor } from "@/components/ProfilePhotoEditor";
import {
  AppearanceRow,
  InstallAppRow,
  PushNotificationsRow,
  SettingsGroup,
  SignOutRow,
} from "@/pages/hacker/settings";
import { useSettingsDialogStore, useUserStore } from "@/shared/stores";

import { useSponsorApplicantsStore } from "../applicants/store";
import { TeamTree } from "./TeamTree";

// Matches the hacker Profile page's cards.
const GROUP_CLASS = "bg-surface theme-light:border theme-light:border-ink/10";

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-h-15 items-center justify-between gap-3 px-5 py-3.5">
      <span className="text-sm font-normal text-ink">{label}</span>
      <span className="flex min-w-0 items-center gap-2 truncate text-sm font-light text-ink/65">
        {value}
      </span>
    </div>
  );
}

export default function SponsorProfilePage() {
  const user = useUserStore((s) => s.user);
  const openSettings = useSettingsDialogStore((s) => s.setOpen);
  const config = useSponsorApplicantsStore((s) => s.config);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  useEffect(() => {
    if (useSponsorApplicantsStore.getState().config) return;
    const controller = new AbortController();
    void fetchConfig(controller.signal);
    return () => controller.abort();
  }, [fetchConfig]);

  const sponsorName = config?.sponsor_name;

  return (
    <div className="mx-auto w-full max-w-2xl px-1 pt-6 pb-8">
      <ProfilePhotoEditor
        fallback={(sponsorName || user?.email || "?")[0].toUpperCase()}
      >
        <h1 className="truncate text-2xl font-light tracking-tight text-ink">
          {sponsorName || "Sponsor"}
        </h1>
        {user?.email && (
          <p className="truncate text-sm font-light text-ink/65">
            {user.email}
          </p>
        )}
      </ProfilePhotoEditor>

      {/* A super admin previewing has no sponsor record. */}
      {sponsorName && (
        <div className="mt-8">
          <SettingsGroup title="Sponsor" className={GROUP_CLASS}>
            <DetailRow label="Company" value={sponsorName} />
            {config.sponsor_tier && (
              <DetailRow label="Tier" value={config.sponsor_tier} />
            )}
            {config.expires_at && (
              <DetailRow
                label="Access until"
                value={new Date(config.expires_at).toLocaleDateString()}
              />
            )}
          </SettingsGroup>
        </div>
      )}

      {sponsorName && (
        <div className="mt-6">
          <SettingsGroup title="Your team" className={GROUP_CLASS}>
            <TeamTree
              sponsorId={config.sponsor_id}
              sponsorName={sponsorName}
              domain={config.access_domain}
            />
          </SettingsGroup>
        </div>
      )}

      {/* The tour is desktop-only. */}
      <div className="mt-6 max-md:hidden">
        <SettingsGroup title="Help" className={GROUP_CLASS}>
          {/* Replays the first-sign-in welcome and tour (SponsorWelcomeDialog). */}
          <Link
            to="/sponsor?welcome"
            className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5"
          >
            <IconHelp className="size-4.5 text-ink" strokeWidth={1.5} />
            <span className="flex-1 text-sm font-normal text-ink">
              Take the tour again
            </span>
            <IconChevronRight className="size-4 text-ink/45" />
          </Link>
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
        <SettingsGroup className={GROUP_CLASS}>
          {/* The hackers' Settings dialog (SponsorLayout renders it): help,
              version, legal links, and deleting the account. */}
          <button
            type="button"
            onClick={() => openSettings(true)}
            className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5"
          >
            <IconSettings className="size-4.5 text-ink" strokeWidth={1.5} />
            <span className="flex-1 text-sm font-normal text-ink">
              Settings
            </span>
            <IconChevronRight className="size-4 text-ink/45" />
          </button>
          <SignOutRow />
        </SettingsGroup>
      </div>
    </div>
  );
}
