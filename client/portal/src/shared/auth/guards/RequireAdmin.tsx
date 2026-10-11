import { useEffect, useRef } from "react";
import { Navigate } from "react-router";
import { useSessionContext } from "supertokens-auth-react/recipe/session";

import { Skeleton } from "@/components/ui/skeleton";
import { themeClass, useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

interface RequireAdminProps {
  children: React.ReactNode;
}

// Rendered outside AdminLayout, so <body> may carry no theme (the hacker layout
// takes its class with it when it unmounts). Paint the user's theme here, or
// the skeleton flashes on a white page.
function AdminLoadingSkeleton() {
  const theme = useTheme();
  return (
    <div
      className={cn(
        themeClass(theme),
        "flex min-h-screen bg-background text-foreground",
      )}
    >
      <div className="w-56 border-r p-4 space-y-4">
        <Skeleton className="h-8 w-32" />
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-6 w-full" />
        ))}
      </div>
      <div className="flex-1 p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}

export default function RequireAdmin({ children }: RequireAdminProps) {
  const session = useSessionContext();
  const { user, loading, authError, fetchUser, clearAuthError } =
    useUserStore();
  const fetchInitiated = useRef(false);

  useEffect(() => {
    // Only fetch user if we have a session and haven't started fetch yet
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

  // session loading or fetching user data
  if (session.loading || loading) {
    return <AdminLoadingSkeleton />;
  }

  // No session
  if (!session.doesSessionExist) {
    return <Navigate to="/" replace />;
  }

  // The /auth/me fetch failed: show the router error page, not an endless loader.
  if (authError) {
    throw new Error(authError.message);
  }

  // Session exists but no user data - show loading while fetch happens
  if (!user) {
    return <AdminLoadingSkeleton />;
  }

  // Final check using user from store
  if (user.role !== "admin" && user.role !== "super_admin") {
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
}
