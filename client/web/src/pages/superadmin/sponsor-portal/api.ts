import {
  deleteRequest,
  getRequest,
  patchRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField, UserRole } from "@/types";

import type {
  SavedSponsorAccess,
  SponsorAccess,
  SponsorAccessPayload,
  SponsorOption,
  SponsorPortalSettings,
} from "./types";

export async function fetchSponsorAccess(
  signal?: AbortSignal,
): Promise<ApiResponse<{ access: SponsorAccess[] }>> {
  return getRequest<{ access: SponsorAccess[] }>(
    "/superadmin/sponsor-access",
    "sponsor access",
    signal,
  );
}

export async function createSponsorAccess(
  payload: SponsorAccessPayload,
): Promise<ApiResponse<SavedSponsorAccess>> {
  return postRequest<SavedSponsorAccess>(
    "/superadmin/sponsor-access",
    payload,
    "sponsor access",
  );
}

export async function updateSponsorAccess(
  id: string,
  payload: SponsorAccessPayload,
): Promise<ApiResponse<SavedSponsorAccess>> {
  return putRequest<SavedSponsorAccess>(
    `/superadmin/sponsor-access/${id}`,
    payload,
    "sponsor access",
  );
}

/** Switches an existing hacker account onto the sponsor role right away. */
export async function makeUserSponsor(
  userId: string,
): Promise<ApiResponse<{ user: { id: string; role: UserRole } }>> {
  return patchRequest<{ user: { id: string; role: UserRole } }>(
    `/superadmin/users/${userId}/role`,
    { role: "sponsor" },
    "user role",
  );
}

export async function deleteSponsorAccess(
  id: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    `/superadmin/sponsor-access/${id}`,
    "sponsor access",
  );
}

export async function fetchSponsorPortalSettings(
  signal?: AbortSignal,
): Promise<ApiResponse<SponsorPortalSettings>> {
  return getRequest<SponsorPortalSettings>(
    "/superadmin/settings/sponsor-portal",
    "sponsor portal settings",
    signal,
  );
}

export async function saveSponsorPortalSettings(
  settings: SponsorPortalSettings,
): Promise<ApiResponse<SponsorPortalSettings>> {
  return putRequest<SponsorPortalSettings>(
    "/superadmin/settings/sponsor-portal",
    settings,
    "sponsor portal settings",
  );
}

export async function fetchSponsorOptions(
  signal?: AbortSignal,
): Promise<ApiResponse<{ sponsors: SponsorOption[] }>> {
  return getRequest<{ sponsors: SponsorOption[] }>(
    "/admin/sponsors",
    "sponsors",
    signal,
  );
}

export async function fetchApplicationFields(
  signal?: AbortSignal,
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return getRequest<{ fields: ApplicationSchemaField[] }>(
    "/superadmin/settings/application-schema",
    "application schema",
    signal,
  );
}
