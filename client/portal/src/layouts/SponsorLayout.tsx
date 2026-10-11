import {
  IconCalendarMonth,
  IconCalendarMonthFilled,
  IconFileCv,
  IconFileCvFilled,
  IconStar,
  IconStarFilled,
  IconUser,
  IconUserFilled,
} from "@tabler/icons-react";
import { useLayoutEffect } from "react";
import { Outlet } from "react-router";

import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { UserSettingsDialog } from "@/pages/hacker/settings";
import { SponsorWelcomeDialog } from "@/pages/sponsor/welcome/SponsorWelcomeDialog";
import { themeClass, useApplyPortalTheme, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";

import { PortalSidebar, type SidebarNavSection } from "./PortalSidebar";

const SECTIONS: SidebarNavSection[] = [
  {
    items: [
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
    ],
  },
];

export default function SponsorLayout() {
  const theme = useTheme();
  useApplyPortalTheme(theme);

  // Same admin chrome as AdminLayout, so the applicants table looks the same.
  useLayoutEffect(() => {
    document.body.classList.add("admin-portal");
    return () => document.body.classList.remove("admin-portal");
  }, []);

  return (
    <SidebarProvider className={cn(themeClass(theme), "h-svh min-h-0!")}>
      <UserSettingsDialog />
      <SponsorWelcomeDialog />
      <PortalSidebar portal="sponsor" theme={theme} sections={SECTIONS} />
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
