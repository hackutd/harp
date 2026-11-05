import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { MyTeamResponse } from "@/shared/lib/teams";
import type { PhotoContentType } from "@/shared/photo";
import type { ApiResponse } from "@/types";

type TeamRes = Promise<ApiResponse<MyTeamResponse>>;

export function fetchMyTeam(signal?: AbortSignal): TeamRes {
  return getRequest<MyTeamResponse>("/teams/me", "team", signal);
}

export function createTeam(name: string): TeamRes {
  return postRequest<MyTeamResponse>("/teams", { name }, "team");
}

export function renameTeam(name: string): TeamRes {
  return putRequest<MyTeamResponse>("/teams/me", { name }, "team");
}

export function leaveTeam(): TeamRes {
  return postRequest<MyTeamResponse>("/teams/me/leave", undefined, "team");
}

export function removeTeammate(userId: string): TeamRes {
  return deleteRequest<MyTeamResponse>(
    `/teams/me/members/${userId}`,
    "teammate",
  );
}

export function inviteTeammate(email: string): TeamRes {
  return postRequest<MyTeamResponse>("/teams/me/invites", { email }, "invite");
}

export function cancelInvite(inviteId: string): TeamRes {
  return deleteRequest<MyTeamResponse>(
    `/teams/me/invites/${inviteId}`,
    "invite",
  );
}

export function acceptInvite(inviteId: string): TeamRes {
  return postRequest<MyTeamResponse>(
    `/teams/invites/${inviteId}/accept`,
    undefined,
    "invite",
  );
}

export function declineInvite(inviteId: string): TeamRes {
  return postRequest<MyTeamResponse>(
    `/teams/invites/${inviteId}/decline`,
    undefined,
    "invite",
  );
}

export function requestTeamPhotoUploadURL(
  contentType: PhotoContentType,
): Promise<ApiResponse<{ upload_url: string; photo_path: string }>> {
  return postRequest(
    "/teams/me/photo-upload-url",
    { content_type: contentType },
    "photo upload URL",
  );
}

export function setTeamPhoto(photoPath: string): TeamRes {
  return putRequest<MyTeamResponse>(
    "/teams/me/photo",
    { photo_path: photoPath },
    "team photo",
  );
}
