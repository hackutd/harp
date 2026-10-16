import { useEffect, useRef } from "react";
import { Navigate, useLocation } from "react-router";
import { useSessionContext } from "supertokens-auth-react/recipe/session";

import { HackerPageLoader } from "@/components/HackerPageLoader";
import { rememberConnectPath } from "@/shared/lib/connect-code";
import { useUserStore } from "@/shared/stores";

interface RequireAuthProps {
  children: React.ReactNode;
  /** Let sponsors through too, for routes both portals share. */
  allowSponsor?: boolean;
}

const RequireAuth = ({ children, allowSponsor = false }: RequireAuthProps) => {
  const session = useSessionContext();
  const location = useLocation();
  const { user, loading, authError, fetchUser, clearAuthError } =
    useUserStore();
  const fetchInitiated = useRef(false);

  useEffect(() => {
    // Only fetch user if we have a session and haven't initiated fetch yet
    if (
      !session.loading &&
      session.doesSessionExist &&
      !user &&
      !loading &&
      !fetchInitiated.current
    ) {
      fetchInitiated.current = true;
      fetchUser();
    }
  }, [session, user, loading, fetchUser]);

  // Drop a failure once its error page replaces this guard, so a remount
  // (Go back / Go home) fetches again instead of rethrowing it.
  useEffect(() => clearAuthError, [clearAuthError]);

  // Show loading if session is loading or actively fetching user data
  if (session.loading || loading) {
    return <HackerPageLoader fullscreen />;
  }

  // No session means not authenticated
  if (!session.doesSessionExist) {
    // A scanned connect code opens once they've signed in.
    rememberConnectPath(location.pathname);
    return <Navigate to="/" replace />;
  }

  // The /auth/me fetch failed: show the router error page, not an endless loader.
  if (authError) {
    throw new Error(authError.message);
  }

  // Session exists but no user data - show loading while fetch happens
  if (!user) {
    return <HackerPageLoader fullscreen />;
  }

  // Sponsors have no hacker portal; theirs is /sponsor.
  if (user.role === "sponsor" && !allowSponsor) {
    return <Navigate to="/sponsor" replace />;
  }

  return <>{children}</>;
};

export default RequireAuth;
