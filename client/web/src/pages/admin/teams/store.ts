import { create } from "zustand";

import { errorAlert, getRequest } from "@/shared/lib/api";
import type { Team } from "@/shared/lib/teams";

interface TeamsAdminState {
  teams: Team[];
  loading: boolean;
  load: (q: string, signal?: AbortSignal) => Promise<void>;
}

export const useTeamsAdminStore = create<TeamsAdminState>((set) => ({
  teams: [],
  loading: true,
  load: async (q, signal) => {
    const res = await getRequest<{ teams: Team[] }>(
      `/admin/teams${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      "teams",
      signal,
    );
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) {
      set({ teams: res.data.teams, loading: false });
      return;
    }
    set({ loading: false });
    if (res.status !== 0) errorAlert(res);
  },
}));
