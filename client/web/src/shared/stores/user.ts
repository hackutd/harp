import { create } from "zustand";

import {
  errorAlert,
  getRequest,
  patchRequest,
  postRequest,
} from "@/shared/lib/api";
import { writeCachedTheme } from "@/shared/lib/theme";
import type { Theme, User } from "@/types";

// Auth error info for handling auth method mismatch
export interface AuthError {
  status: number;
  message: string;
}

// User Store State
export interface UserState {
  user: User | null;
  loading: boolean;
  authError: AuthError | null;
  fetchUser: () => Promise<void>;
  setUser: (user: User | null) => void;
  clearUser: () => void;
  clearAuthError: () => void;
  updateTheme: (theme: Theme) => Promise<void>;
  /**
   * Takes the sponsor access offered on the user (see User.sponsorAccess).
   * On success the user becomes a sponsor and the guards route them to
   * /sponsor. Resolves to whether the switch happened.
   */
  switchToSponsor: () => Promise<boolean>;
}

export const useUserStore = create<UserState>((set, get) => ({
  user: null,
  loading: false,
  authError: null,
  fetchUser: async () => {
    set({ loading: true, authError: null });
    const res = await getRequest<User>("/auth/me", "user");
    if (res.status === 200 && res.data) {
      writeCachedTheme(res.data.theme);
      set({ user: res.data, loading: false });
    } else {
      // 409 auth method mismatch
      set({
        user: null,
        loading: false,
        authError: res.error
          ? { status: res.status, message: res.error }
          : null,
      });
    }
  },
  setUser: (user) => set({ user }),
  clearUser: () => set({ user: null, authError: null }),
  clearAuthError: () => set({ authError: null }),
  // Optimistic: the portal repaints on tap, and rolls back if the save fails.
  updateTheme: async (theme) => {
    const user = get().user;
    if (!user || user.theme === theme) return;

    const previous = user.theme;
    writeCachedTheme(theme);
    set({ user: { ...user, theme } });

    const res = await patchRequest<User>("/users/me/theme", { theme }, "theme");
    const current = get().user;
    // Signed out, or another change landed meanwhile: leave that state alone.
    if (!current || current.id !== user.id || current.theme !== theme) return;

    if (res.status === 200 && res.data) {
      set({ user: res.data });
    } else {
      writeCachedTheme(previous);
      set({ user: { ...current, theme: previous } });
      errorAlert(res);
    }
  },
  switchToSponsor: async () => {
    const user = get().user;
    if (!user?.sponsorAccess) return false;

    const res = await postRequest<User>(
      "/users/me/sponsor-role",
      {},
      "sponsor access",
    );
    const current = get().user;
    // Signed out meanwhile: nothing to update.
    if (!current || current.id !== user.id) return false;

    if (res.status === 200 && res.data) {
      set({ user: res.data });
      return true;
    }
    errorAlert(res);
    // A 403 means the access was revoked or expired since /auth/me ran, so
    // the offer is stale and should disappear rather than keep failing.
    if (res.status === 403) {
      set({ user: { ...current, sponsorAccess: undefined } });
    }
    return false;
  },
}));
