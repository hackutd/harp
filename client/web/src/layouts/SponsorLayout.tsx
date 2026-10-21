import {
  IconCalendarMonth,
  IconCalendarMonthFilled,
  IconFileCv,
  IconFileCvFilled,
  IconQrcode,
  IconStar,
  IconStarFilled,
  IconUser,
  IconUserFilled,
  IconUsers,
} from "@tabler/icons-react";
import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router";

import { IconUsersFilled } from "@/components/IconUsersFilled";
import { InstallPromptHost } from "@/components/InstallPromptHost";
import { PushPromptHost } from "@/components/PushPromptHost";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useDirectoryStore } from "@/pages/hacker/directory/store";
import { UserSettingsDialog } from "@/pages/hacker/settings";
import { SponsorWelcomeDialog } from "@/pages/sponsor/welcome/SponsorWelcomeDialog";
import { themeClass, useApplyPortalTheme, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { MobileTabBar } from "./MobileTabBar";
import { PortalSidebar, type SidebarNavSection } from "./PortalSidebar";

const ITEMS: SidebarNavSection["items"] = [
  {
    label: "Applicants",
    to: "/sponsor",
    icon: IconFileCv,
    activeIcon: IconFileCvFilled,
    end: true,
  },
  {
    label: "Starred",
    to: "/sponsor/starred",
    icon: IconStar,
    activeIcon: IconStarFilled,
    end: true,
  },
  {
    label: "Schedule",
    to: "/sponsor/schedule",
    icon: IconCalendarMonth,
    activeIcon: IconCalendarMonthFilled,
    end: true,
  },
  {
    label: "Profile",
    to: "/sponsor/profile",
    icon: IconUser,
    activeIcon: IconUserFilled,
    end: true,
  },
];

export default function SponsorLayout() {
  const theme = useTheme();
  useApplyPortalTheme(theme);
  const { pathname } = useLocation();

  // Real sponsors get the directory; a super admin previewing this portal
  // uses it from the hacker view as themselves. Status is re-read on every
  // navigation so the request badge stays current.
  const sponsor = useUserStore((s) => s.user?.role === "sponsor");
  const directory = useDirectoryStore((s) => s.status);
  const fetchDirectoryStatus = useDirectoryStore((s) => s.fetchStatus);
  useEffect(() => {
    if (!sponsor) return;
    const controller = new AbortController();
    void fetchDirectoryStatus(controller.signal);
    return () => controller.abort();
  }, [sponsor, fetchDirectoryStatus, pathname]);

  const sections: SidebarNavSection[] = [
    {
      items:
        sponsor && directory?.access
          ? [
              ...ITEMS.slice(0, 2),
              {
                label: "Directory",
                to: "/sponsor/directory",
                icon: IconUsers,
                activeIcon: IconUsersFilled,
                end: false,
                badge: directory.pending_requests,
              },
              {
                label: "Scan",
                to: "/sponsor/scan",
                icon: IconQrcode,
                end: true,
              },
              ...ITEMS.slice(2),
            ]
          : ITEMS,
    },
  ];

  // Phones get the hacker tab bar. With the directory there are six items,
  // so Starred (Applicants filters to starred too) is left to desktop,
  // and the directory is named Explore as it is for hackers.
  const items = sections[0].items;
  const tabItems = (
    items.length > 5 ? items.filter((i) => i.to !== "/sponsor/starred") : items
  ).map((i) =>
    i.to === "/sponsor/directory" ? { ...i, label: "Explore" } : i,
  );

  // Pages shared with the hacker portal pad themselves, so phones show them
  // as hackers see them rather than inside this layout's padding too.
  const hackerPage = /^\/sponsor\/(directory|schedule|scan)(\/|$)/.test(
    pathname,
  );
  // The applicants table scrolls inside its own card, so on phones the card
  // stops above the floating tab bar rather than running under it.
  const tablePage = /^\/sponsor(\/starred)?\/?$/.test(pathname);

  // Same admin chrome as AdminLayout, so the applicants table looks the same.
  useLayoutEffect(() => {
    document.body.classList.add("admin-portal");
    return () => document.body.classList.remove("admin-portal");
  }, []);

  return (
    <SidebarProvider className={cn(themeClass(theme), "h-svh min-h-0!")}>
      <UserSettingsDialog />
      <SponsorWelcomeDialog />
      {/* The add-to-home-screen guide and push offer hackers get (connect
          requests and acceptances arrive as pushes); not for a super admin
          previewing on their own phone. */}
      {sponsor && (
        <>
          <InstallPromptHost />
          <PushPromptHost />
        </>
      )}
      <PortalSidebar portal="sponsor" theme={theme} sections={sections} />
      <SidebarInset className="overflow-hidden">
        {/* The scroller has no padding so sticky headers (the schedule's day
            strip) pin to its very top edge instead of 16px below it. */}
        <div className="flex flex-1 flex-col overflow-y-auto min-h-0 min-w-0">
          {/* *:w-full: the hacker pages centre with mx-auto, which in a flex
              column would shrink them to their content instead of filling. */}
          <div
            className={cn(
              "flex flex-1 flex-col min-h-0 *:w-full",
              hackerPage ? "md:p-4" : "p-4",
              tablePage && "max-md:pb-[calc(6rem+env(safe-area-inset-bottom))]",
            )}
          >
            <Outlet />
            {/* Room to scroll past the phone tab bar. A spacer, not padding:
                this box is held to the screen height (min-h-0, so the
                applicants table scrolls inside it), and a taller page spills
                past its padding, while the spacer stacks below the page. */}
            {!tablePage && (
              <div
                aria-hidden
                className="h-[calc(5rem+env(safe-area-inset-bottom))] shrink-0 md:hidden"
              />
            )}
          </div>
        </div>
      </SidebarInset>
      <MobileTabBar items={tabItems} />
    </SidebarProvider>
  );
}
