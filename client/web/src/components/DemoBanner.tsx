import { useState } from "react";
import { useSessionContext } from "supertokens-auth-react/recipe/session";

import {
  DEMO_HOME,
  demoLogin,
  type DemoRole,
  useDemoConfig,
} from "@/shared/demo";
import { errorAlert } from "@/shared/lib/api";

const ROLE_LABEL: Record<DemoRole, string> = {
  hacker: "hacker",
  super_admin: "super admin",
};

/**
 * Shown on every page of the public demo: says the data is thrown away, and
 * lets a signed-in visitor swap between the demo hacker and super admin.
 * Renders nothing on a normal deployment.
 */
export function DemoBanner() {
  const demo = useDemoConfig();
  const session = useSessionContext();
  const [pending, setPending] = useState<DemoRole | null>(null);

  if (!demo?.enabled) return null;

  const role =
    !session.loading && session.doesSessionExist
      ? (session.accessTokenPayload.role as string | undefined)
      : undefined;
  const other: DemoRole | null = !role
    ? null
    : role === "super_admin"
      ? "hacker"
      : "super_admin";

  const handleSwitch = async (target: DemoRole) => {
    setPending(target);
    const res = await demoLogin(target);
    if (res.status !== 200) {
      setPending(null);
      errorAlert(res);
      return;
    }
    // A full load, so nothing cached for the previous account survives.
    window.location.assign(DEMO_HOME[target]);
  };

  return (
    <aside
      aria-label="Demo notice"
      data-demo-banner={other ? "signed-in" : "signed-out"}
      className="pointer-events-none fixed inset-x-0 z-[100] flex justify-center px-2 max-sm:top-[max(0.375rem,env(safe-area-inset-top))] sm:bottom-3"
    >
      <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-neutral-900/95 py-1 pr-1 pl-3 text-[11px] leading-none whitespace-nowrap text-white shadow-lg backdrop-blur sm:text-xs">
        <span className="py-1">
          <span className="font-semibold text-amber-300">Demo.</span>
          <span className="max-sm:hidden"> Not a real event.</span> Data resets
          every {formatInterval(demo.reset_hours)}
          <span className="max-sm:hidden"> and no email is sent</span>.
        </span>
        {other && (
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => void handleSwitch(other)}
            className="rounded-full bg-white px-2.5 py-1 font-medium text-neutral-900 hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
          >
            {pending ? "Switching..." : `Switch to ${ROLE_LABEL[other]}`}
          </button>
        )}
      </div>
    </aside>
  );
}

function formatInterval(hours: number): string {
  if (hours === 24) return "day";
  if (hours === 1) return "hour";
  return `${hours} hours`;
}
