import {
  IconBell,
  IconBellFilled,
  IconCalendarMonth,
  IconCalendarMonthFilled,
  IconCpu,
  IconHome,
  IconHomeFilled,
  IconTicket,
  IconTicketFilled,
  IconUser,
  IconUserFilled,
  IconUsers,
} from "@tabler/icons-react";
import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";

import { IconUsersFilled } from "@/components/IconUsersFilled";
import { InstallPromptHost } from "@/components/InstallPromptHost";
import { PushPromptHost } from "@/components/PushPromptHost";
import { SponsorAccessPromptHost } from "@/components/SponsorAccessPromptHost";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ChatWidget, useChatPagePadding } from "@/pages/hacker/chat";
import { AcceptanceTicketDialog } from "@/pages/hacker/components/AcceptanceTicket";
import { useDirectoryStore } from "@/pages/hacker/directory/store";
import { useNotificationsStore } from "@/pages/hacker/notifications/store";
import { UserSettingsDialog } from "@/pages/hacker/settings";
import { useTeamStore } from "@/pages/hacker/team/store";
import { themeClass, useApplyPortalTheme, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { MOBILE_TAB_BAR_PADDING, MobileTabBar } from "./MobileTabBar";
import { PortalSidebar, type SidebarNavItem as NavItem } from "./PortalSidebar";

const NAV_ITEMS: NavItem[] = [
  {
    label: "Home",
    to: "/app",
    icon: IconHome,
    activeIcon: IconHomeFilled,
    end: true,
  },
  {
    label: "Scan",
    to: "/app/scan",
    icon: IconTicket,
    activeIcon: IconTicketFilled,
    end: false,
  },
  {
    label: "Schedule",
    to: "/app/schedule",
    icon: IconCalendarMonth,
    activeIcon: IconCalendarMonthFilled,
    end: false,
  },
  {
    label: "Notifications",
    to: "/app/notifications",
    icon: IconBell,
    activeIcon: IconBellFilled,
    end: false,
  },
  {
    label: "Profile",
    to: "/app/profile",
    icon: IconUser,
    activeIcon: IconUserFilled,
    end: false,
  },
];

const DIRECTORY_ITEM: NavItem = {
  label: "Directory",
  to: "/app/directory",
  icon: IconUsers,
  activeIcon: IconUsersFilled,
  end: false,
};

// Hardware opens with the directory (same RSVP rule), so it rides on the
// directory status rather than fetching its own.
const HARDWARE_ITEM: NavItem = {
  label: "Hardware & 3D prints",
  to: "/app/hardware",
  icon: IconCpu,
  activeIcon: IconCpu,
  end: false,
};

// The mobile tab bar drops Notifications (the dashboard feed links to it), so
// the remaining tabs keep room for their labels, and Hardware, which is a
// desktop page: the desk runs from laptops and the catalog wants columns.
const NOTIFICATIONS_PATH = "/app/notifications";

// On Profile until the hacker has a team; opens the profile's team section.
const CREATE_TEAM_DOT: NavItem["dot"] = {
  label: "Create team",
  icon: IconUsers,
  to: "/app/profile?editTeam=1#team",
};

export default function HackerLayout() {
  const location = useLocation();
  const theme = useTheme();
  useApplyPortalTheme(theme);
  // Someone with sponsor access is most likely here to recruit, so the
  // hacker onboarding (install the app, allow push) waits until that offer
  // is off the table rather than stacking a second dialog on top of it.
  // Both remain reachable from Profile > Preferences in the meantime.
  const hasSponsorOffer = useUserStore((s) => !!s.user?.sponsorAccess);

  // The Directory tab opens once the hacker has RSVPed. Status is re-read on
  // every navigation so the request badge stays current.
  const directory = useDirectoryStore((s) => s.status);
  const fetchDirectoryStatus = useDirectoryStore((s) => s.fetchStatus);
  useEffect(() => {
    const controller = new AbortController();
    void fetchDirectoryStatus(controller.signal);
    return () => controller.abort();
  }, [fetchDirectoryStatus, location.pathname]);

  // Teams open on the same RSVP rule; Profile carries a Create team circle
  // until the hacker has created or joined a team.
  const hasDirectory = !!directory?.access;
  const loadTeam = useTeamStore((s) => s.load);
  const noTeam = useTeamStore((s) => !!s.data && !s.data.team);
  useEffect(() => {
    if (!hasDirectory) return;
    const controller = new AbortController();
    void loadTeam(controller.signal);
    return () => controller.abort();
  }, [hasDirectory, loadTeam]);

  // Unread count for the Notifications badge, re-read on every navigation
  // like the directory status. The page itself clears it.
  const unread = useNotificationsStore((s) => s.unread);
  const loadUnread = useNotificationsStore((s) => s.load);
  const onNotifications = location.pathname === NOTIFICATIONS_PATH;
  useEffect(() => {
    if (onNotifications) return;
    const controller = new AbortController();
    void loadUnread(controller.signal);
    return () => controller.abort();
  }, [loadUnread, location.pathname, onNotifications]);

  const navItems: NavItem[] = (
    directory?.access
      ? [
          NAV_ITEMS[0],
          { ...DIRECTORY_ITEM, badge: directory.pending_requests },
          HARDWARE_ITEM,
          ...NAV_ITEMS.slice(1),
        ]
      : NAV_ITEMS
  ).map((item) =>
    noTeam && item.to === "/app/profile"
      ? { ...item, dot: CREATE_TEAM_DOT }
      : item.to === NOTIFICATIONS_PATH
        ? { ...item, badge: unread }
        : item,
  );
  // On phones the directory is a swipeable card stack, named to match.
  const tabItems = navItems
    .filter(
      (item) => item.to !== NOTIFICATIONS_PATH && item.to !== HARDWARE_ITEM.to,
    )
    .map((item) =>
      item.to === DIRECTORY_ITEM.to ? { ...item, label: "Explore" } : item,
    );

  // The application wizard has its own fixed bottom bar, so the mobile tab
  // bar is hidden there to avoid overlap.
  const hideMobileNav = location.pathname.startsWith("/app/apply");
  // Extra bottom room on pages that scroll, so their last lines can clear
  // the chat launcher.
  const chatPadding = useChatPagePadding();

  return (
    <SidebarProvider
      className={cn(themeClass(theme), "min-h-svh bg-canvas text-ink")}
    >
      {/* Onboarding prompts live here, not in providers.tsx, so they never
          appear on the admin portal or the public auth pages. */}
      {hasSponsorOffer ? (
        <SponsorAccessPromptHost />
      ) : (
        <>
          <InstallPromptHost />
          <PushPromptHost />
        </>
      )}
      <UserSettingsDialog />
      <AcceptanceTicketDialog />
      <PortalSidebar
        portal="hacker"
        theme={theme}
        sections={[{ items: navItems }]}
      />

      {/* Page content */}
      <SidebarInset
        className={cn(
          "zero-hacker-surface bg-canvas",
          chatPadding ?? (hideMobileNav ? "pb-0" : MOBILE_TAB_BAR_PADDING),
        )}
      >
        <div key={location.pathname} className="animate-page-enter">
          <Outlet />
        </div>
      </SidebarInset>

      {!hideMobileNav && <MobileTabBar items={tabItems} />}

      <ChatWidget />
    </SidebarProvider>
  );
}
