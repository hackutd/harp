import type { ReactNode } from "react";
import { Link } from "react-router";

interface NotificationRowProps {
  href?: string | null;
  unseen?: boolean;
  children: ReactNode;
}

/** One notification row: links when it has a target, dot right-centred while unseen. */
export function NotificationRow({
  href,
  unseen,
  children,
}: NotificationRowProps) {
  const rowClass = "relative block py-3.5 pr-9 pl-4";
  const linkClass = `${rowClass} transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5`;
  const content = (
    <>
      {unseen && (
        <span className="absolute top-1/2 right-4 size-2 -translate-y-1/2 rounded-full bg-(--notify-accent)">
          <span className="sr-only">New</span>
        </span>
      )}
      {children}
    </>
  );

  if (!href) return <div className={rowClass}>{content}</div>;
  // In-app paths route client-side; anything else is a full navigation.
  if (href.startsWith("/") && !href.startsWith("//")) {
    return (
      <Link to={href} className={linkClass}>
        {content}
      </Link>
    );
  }
  return (
    <a href={href} className={linkClass}>
      {content}
    </a>
  );
}
