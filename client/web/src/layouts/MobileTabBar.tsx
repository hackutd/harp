import { NavLink, useLocation } from "react-router";

import type { SidebarNavItem as NavItem } from "./PortalSidebar";

// Uniform inset (rem) applied on every side of the bottom-nav bubble so the
// gap around the active bubble is identical top/bottom/left/right. Matches the
// bar's padding (p-[BOTTOM_NAV_PAD]) and the bubble's inset-y.
const BOTTOM_NAV_PAD = 0.375;

/** Bottom padding the page needs on phones to clear the tab bar. */
export const MOBILE_TAB_BAR_PADDING =
  "pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0";

function activeIndex(items: NavItem[], pathname: string): number {
  return items.findIndex((item) =>
    item.end
      ? pathname === item.to
      : pathname === item.to || pathname.startsWith(item.to + "/"),
  );
}

/**
 * Mobile bottom tab bar: a floating glass capsule, with a scroll-edge blur
 * behind it so content dissolves under the bar. It floats a bit above the
 * home indicator (HIG: never flush against it) and keeps a minimum gap when
 * there is no inset, e.g. above Safari's toolbar.
 */
export function MobileTabBar({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation();
  const index = activeIndex(items, pathname);

  return (
    <div className="md:hidden">
      <div aria-hidden className="zero-tabbar-edge z-30" />
      <div
        className="fixed inset-x-3 z-40"
        style={{
          bottom: "max(1.25rem, calc(0.5rem + env(safe-area-inset-bottom)))",
        }}
      >
        <nav
          aria-label="Primary"
          className="zero-tabbar"
          style={{ padding: `${BOTTOM_NAV_PAD}rem` }}
        >
          {/* Always mounted so it slides between tabs rather than
              remounting; it fades out on routes outside the tab set. */}
          <span
            aria-hidden
            className="zero-tabbar-pill"
            style={{
              top: `${BOTTOM_NAV_PAD}rem`,
              bottom: `${BOTTOM_NAV_PAD}rem`,
              left: `${BOTTOM_NAV_PAD}rem`,
              width: `calc((100% - ${2 * BOTTOM_NAV_PAD}rem) / ${items.length})`,
              transform: `translateX(${Math.max(index, 0) * 100}%)`,
              opacity: index >= 0 ? 1 : 0,
            }}
          />
          {items.map(({ label, to, icon, activeIcon, end, badge, dot }) => (
            <NavLink key={to} to={to} end={end} className="zero-tabbar-item">
              {({ isActive }) => {
                const Icon = isActive ? (activeIcon ?? icon) : icon;
                return (
                  <>
                    <Icon
                      className="size-[1.375rem]"
                      strokeWidth={isActive ? 2 : 1.75}
                    />
                    <span className="zero-tabbar-label">{label}</span>
                    {(!!badge || dot) && (
                      <span
                        role="status"
                        aria-label={badge ? `${badge} waiting` : dot?.label}
                        className="absolute top-2 left-[calc(50%+0.4rem)] size-2 rounded-full bg-tide"
                      />
                    )}
                  </>
                );
              }}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
