import {
  IconCalendarMonth,
  IconCalendarMonthFilled,
  IconFileCv,
  IconFileCvFilled,
  IconStar,
  IconStarFilled,
  IconUser,
  IconUserFilled,
  IconUsers,
} from "@tabler/icons-react";
import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router";

import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { useDirectoryStore } from "@/pages/hacker/directory/store";
import { UserSettingsDialog } from "@/pages/hacker/settings";
import { SponsorWelcomeDialog } from "@/pages/sponsor/welcome/SponsorWelcomeDialog";
import { themeClass, useApplyPortalTheme, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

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
                end: false,
                badge: directory.pending_requests,
              },
              ...ITEMS.slice(2),
            ]
          : ITEMS,
    },
  ];

  // Same admin chrome as AdminLayout, so the applicants table looks the same.
  useLayoutEffect(() => {
    document.body.classList.add("admin-portal");
    return () => document.body.classList.remove("admin-portal");
  }, []);

  return (
    <SidebarProvider className={cn(themeClass(theme), "h-svh min-h-0!")}>
      <UserSettingsDialog />
      <SponsorWelcomeDialog />
      <PortalSidebar portal="sponsor" theme={theme} sections={sections} />
      <SidebarInset className="overflow-hidden">
        <header className="flex items-center gap-2 border-b px-4 py-2 md:hidden">
          <SidebarTrigger />
        </header>
        {/* The scroller has no padding so sticky headers (the schedule's day
            strip) pin to its very top edge instead of 16px below it. */}
        <div className="flex flex-1 flex-col overflow-y-auto min-h-0 min-w-0">
          {/* *:w-full: the hacker pages centre with mx-auto, which in a flex
              column would shrink them to their content instead of filling. */}
          <div className="flex flex-1 flex-col p-4 min-h-0 *:w-full">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
