import { IconUsers } from "@tabler/icons-react";
import { useLayoutEffect } from "react";
import { Outlet } from "react-router";

import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { UserSettingsDialog } from "@/pages/hacker/settings";
import { themeClass, useApplyPortalTheme, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";

import { PortalSidebar, type SidebarNavSection } from "./PortalSidebar";

const SECTIONS: SidebarNavSection[] = [
  {
    items: [
      { label: "Applicants", to: "/sponsor", icon: IconUsers, end: true },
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
      <PortalSidebar portal="sponsor" theme={theme} sections={SECTIONS} />
      <SidebarInset className="overflow-hidden">
        <header className="flex items-center gap-2 border-b px-4 py-2 md:hidden">
          <SidebarTrigger />
        </header>
        <div className="flex flex-1 flex-col p-4 min-h-0 min-w-0">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
