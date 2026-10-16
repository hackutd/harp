import { useEffect, useRef } from "react";
import { Navigate } from "react-router";
import { useSessionContext } from "supertokens-auth-react/recipe/session";

import { Skeleton } from "@/components/ui/skeleton";
import { useUserStore } from "@/shared/stores";

interface RequireSponsorProps {
  children: React.ReactNode;
}

// Sponsors, plus super admins previewing what sponsors see.
const RequireSponsor = ({ children }: RequireSponsorProps) => {
  const session = useSessionContext();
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
    return (
      <div className="flex-1 p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  // No session means not authenticated
  if (!session.doesSessionExist) {
    return <Navigate to="/" replace />;
  }

  // The /auth/me fetch failed: show the router error page, not an endless loader.
  if (authError) {
    throw new Error(authError.message);
  }

  // Session exists but no user data - show loading while fetch happens
  if (!user) {
    return (
      <div className="flex-1 p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  // Final check using user from store (source of truth after API call)
  if (user.role !== "sponsor" && user.role !== "super_admin") {
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
};

export default RequireSponsor;
