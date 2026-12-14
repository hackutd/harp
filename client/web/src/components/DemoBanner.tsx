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
      className="pointer-events-none fixed inset-x-0 bottom-3 z-[100] flex justify-center px-3"
    >
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-white/15 bg-neutral-900/95 px-4 py-2 text-xs text-white shadow-lg backdrop-blur">
        <span>
          <span className="font-semibold text-amber-300">Demo.</span> Not a real
          event. Data resets every {formatInterval(demo.reset_hours)} and no
          email is sent.
        </span>
        {other && (
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => void handleSwitch(other)}
            className="rounded-full bg-white px-3 py-1 font-medium text-neutral-900 hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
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
