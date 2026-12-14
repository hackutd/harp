import { getRequest, postRequest } from "@/shared/lib/api";

export type DemoRole = "hacker" | "super_admin";

export interface DemoConfig {
  enabled: boolean;
  /** How often the demo data is rebuilt. 0 outside the demo. */
  reset_hours: number;
}

const DEMO_OFF: DemoConfig = { enabled: false, reset_hours: 0 };

let cached: Promise<DemoConfig> | null = null;

/**
 * Whether this deployment is the public demo. Asked once per page load; a
 * failed request reads as "not the demo" and is asked again next time.
 */
export function fetchDemoConfig(): Promise<DemoConfig> {
  cached ??= getRequest<DemoConfig>("/demo", "demo mode").then((res) => {
    if (res.status === 200 && res.data) return res.data;
    cached = null;
    return DEMO_OFF;
  });
  return cached;
}

/** Signs the visitor in as the seeded demo hacker or super admin. */
export function demoLogin(role: DemoRole) {
  return postRequest<{ role: DemoRole }>("/demo/login", { role }, "demo login");
}

/** Where each demo account starts. */
export const DEMO_HOME: Record<DemoRole, string> = {
  hacker: "/app",
  super_admin: "/admin",
};

/** Test-only: forget the cached answer. */
export function resetDemoConfigCache() {
  cached = null;
}
