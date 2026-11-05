import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import type { MyTeamResponse } from "@/shared/lib/teams";
import {
  MAX_PHOTO_SIZE_BYTES,
  PHOTO_CONTENT_TYPES,
  type PhotoContentType,
  uploadPhotoToSignedURL,
} from "@/shared/photo";
import type { ApiResponse } from "@/types";

import { fetchMyTeam, requestTeamPhotoUploadURL, setTeamPhoto } from "./api";

interface TeamState {
  data: MyTeamResponse | null;
  loaded: boolean;
  busy: boolean;
  load: (signal?: AbortSignal) => Promise<void>;
  /**
   * Runs a team action. Every team route answers with the whole team, so a
   * success just replaces it. Resolves true on success.
   */
  run: (
    action: () => Promise<ApiResponse<MyTeamResponse>>,
    success?: string,
  ) => Promise<boolean>;
  uploadPhoto: (file: File) => Promise<boolean>;
}

// One copy for the dashboard's invite cards, the profile and the hardware
// sheets, so an accept on one shows on the others.
export const useTeamStore = create<TeamState>((set, get) => ({
  data: null,
  loaded: false,
  busy: false,

  load: async (signal) => {
    const res = await fetchMyTeam(signal);
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) {
      set({ data: res.data, loaded: true });
    } else {
      // A hacker without a confirmed RSVP is refused; there's nothing to show.
      set({ loaded: true });
    }
  },

  run: async (action, success) => {
    set({ busy: true });
    const res = await action();
    set({ busy: false });
    if ((res.status === 200 || res.status === 201) && res.data) {
      set({ data: res.data, loaded: true });
      if (success) toast.success(success);
      return true;
    }
    errorAlert(res);
    return false;
  },

  uploadPhoto: async (file) => {
    if (!PHOTO_CONTENT_TYPES.includes(file.type as PhotoContentType)) {
      toast.error("Use a JPG, PNG, or WebP photo");
      return false;
    }
    if (file.size > MAX_PHOTO_SIZE_BYTES) {
      toast.error("Photos need to be under 2 MB");
      return false;
    }
    set({ busy: true });
    const urlRes = await requestTeamPhotoUploadURL(
      file.type as PhotoContentType,
    );
    if (urlRes.status !== 200 || !urlRes.data) {
      set({ busy: false });
      errorAlert(urlRes);
      return false;
    }
    const uploaded = await uploadPhotoToSignedURL(urlRes.data.upload_url, file);
    if (uploaded.error) {
      set({ busy: false });
      toast.error("Photo upload failed. Please try again.");
      return false;
    }
    const path = urlRes.data.photo_path;
    return get().run(() => setTeamPhoto(path), "Team photo updated");
  },
}));
