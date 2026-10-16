import {
  IconChevronRight,
  IconExternalLink,
  IconFileDescription,
  IconHelpCircle,
  IconInfoCircle,
  IconMail,
  IconMessageCircle,
  IconShieldLock,
  IconX,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchLegalConfig } from "@/pages/public/api";
import type { LegalConfig } from "@/pages/public/types";
import { useSettingsDialogStore, useUserStore } from "@/shared/stores";

import { DeleteAccountRow, SignOutRow } from "./components/AccountActionRows";
import { PhotoSourceRow } from "./components/PhotoSourceRow";
import { SettingsGroup } from "./components/SettingsGroup";

// Black dialog, sidebar-grey cards: the same pairing as the Profile page.
const GROUP_CLASS = "bg-surface theme-light:border theme-light:border-ink/10";
// Read-only rows; ROW_CLASS adds the hover for links and buttons.
const STATIC_ROW_CLASS =
  "flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left";
const ROW_CLASS = `${STATIC_ROW_CLASS} transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5`;
const ICON_CLASS = "size-4.5 shrink-0 text-ink";
const TRAILING_CLASS = "size-4 shrink-0 text-ink/65";

const APP_VERSION: string | undefined = import.meta.env.VITE_APP_VERSION;

/** A row's label with an optional muted line under it. */
function RowText({ title, detail }: { title: string; detail?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-normal text-ink">{title}</span>
      {detail && (
        <span className="block truncate text-xs font-light text-ink/65">
          {detail}
        </span>
      )}
    </span>
  );
}

/**
 * The account Settings dialog, rendered once by each portal layout and opened
 * through useSettingsDialogStore. It holds the account, help, and legal rows
 * (links and contact email set by super admins in Hackathon settings);
 * everyday preferences and the resume live on the Profile page.
 */
export function UserSettingsDialog() {
  const open = useSettingsDialogStore((s) => s.open);
  const setOpen = useSettingsDialogStore((s) => s.setOpen);
  const email = useUserStore((s) => s.user?.email);
  // The FAQ lives in the hacker portal, which sends sponsors back to /sponsor.
  const showFaq = useUserStore((s) => s.user?.role !== "sponsor");
  const [legal, setLegal] = useState<LegalConfig | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetchLegalConfig(controller.signal).then((res) => {
      if (res.status === 200 && res.data) setLegal(res.data);
    });
    return () => controller.abort();
  }, [open]);

  // Unset documents are empty strings; show only the ones configured.
  const legalLinks = [
    {
      label: "Terms of Service",
      url: legal?.terms_url,
      icon: IconFileDescription,
    },
    {
      label: "Privacy Policy",
      url: legal?.privacy_policy_url,
      icon: IconShieldLock,
    },
  ].filter((link) => link.url);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        // Focus the dialog itself, not its first row, so opening it does
        // not light up a button; Tab still walks into the rows.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        showCloseButton={false}
        // Phones: a full-screen sheet instead of a centred card.
        className="flex max-h-[90svh] flex-col gap-0 overflow-hidden bg-canvas! p-0 max-sm:top-0 max-sm:left-0 max-sm:h-svh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:max-w-xl lg:max-w-2xl"
      >
        <DialogClose className="absolute top-2.5 right-3 z-10 flex size-10 items-center justify-center rounded-full bg-surface text-ink transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink/40 theme-light:border theme-light:border-ink/10 max-sm:top-[calc(0.625rem+env(safe-area-inset-top))]">
          <IconX className="size-4.5" strokeWidth={1.75} />
          <span className="sr-only">Close</span>
        </DialogClose>
        <DialogHeader className="shrink-0 border-b border-ink/10 px-5 py-4 text-left max-sm:pt-[calc(1rem+env(safe-area-inset-top))]">
          <DialogTitle className="text-lg font-light tracking-tight text-ink">
            Settings
          </DialogTitle>
          <DialogDescription className="sr-only">
            Help, legal documents, and your account.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <SettingsGroup title="Help" className={GROUP_CLASS}>
            {showFaq && (
              <Link
                to="/app/faq"
                onClick={() => setOpen(false)}
                className={ROW_CLASS}
              >
                <IconHelpCircle className={ICON_CLASS} strokeWidth={1.5} />
                <RowText title="FAQ" />
                <IconChevronRight
                  className={TRAILING_CLASS}
                  strokeWidth={1.5}
                />
              </Link>
            )}
            {legal?.contact_email && (
              <a href={`mailto:${legal.contact_email}`} className={ROW_CLASS}>
                <IconMessageCircle className={ICON_CLASS} strokeWidth={1.5} />
                <RowText
                  title="Contact organizers"
                  detail={legal.contact_email}
                />
                <IconExternalLink
                  aria-hidden
                  className={TRAILING_CLASS}
                  strokeWidth={1.5}
                />
              </a>
            )}
            {APP_VERSION && (
              <div className={STATIC_ROW_CLASS}>
                <IconInfoCircle className={ICON_CLASS} strokeWidth={1.5} />
                <RowText title="Version" />
                <span className="text-sm font-light text-ink/65 tabular-nums">
                  {APP_VERSION}
                </span>
              </div>
            )}
          </SettingsGroup>

          {legalLinks.length > 0 && (
            <SettingsGroup title="Legal" className={GROUP_CLASS}>
              {legalLinks.map(({ label, url, icon: Icon }) => (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={ROW_CLASS}
                >
                  <Icon className={ICON_CLASS} strokeWidth={1.5} />
                  <RowText title={label} />
                  <IconExternalLink
                    aria-hidden
                    className={TRAILING_CLASS}
                    strokeWidth={1.5}
                  />
                </a>
              ))}
            </SettingsGroup>
          )}

          <SettingsGroup title="Account" className={GROUP_CLASS}>
            {email && (
              <div className={STATIC_ROW_CLASS}>
                <IconMail className={ICON_CLASS} strokeWidth={1.5} />
                <RowText title="Signed in as" detail={email} />
              </div>
            )}
            <PhotoSourceRow />
            <SignOutRow />
            <DeleteAccountRow />
          </SettingsGroup>
        </div>
      </DialogContent>
    </Dialog>
  );
}
