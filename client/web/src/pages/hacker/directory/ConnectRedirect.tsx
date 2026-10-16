import { Navigate, useParams } from "react-router";

import { useUserStore } from "@/shared/stores";

interface ConnectRedirectProps {
  kind: "user" | "booth";
}

/**
 * A scanned /u/<userId> or /s/<sponsorId> code, sent on to the card or booth
 * page in whichever portal the scanner uses.
 */
export default function ConnectRedirect({ kind }: ConnectRedirectProps) {
  const { id = "" } = useParams();
  const role = useUserStore((s) => s.user?.role);
  const base = role === "sponsor" ? "/sponsor/directory" : "/app/directory";
  const to =
    kind === "user"
      ? `${base}?user=${encodeURIComponent(id)}`
      : `${base}/booth/${encodeURIComponent(id)}`;
  return <Navigate to={to} replace />;
}
