import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";

import type {
  DirectoryBooth,
  DirectoryMe,
  DirectoryMember,
  DirectoryPage,
  DirectoryProfileInput,
  DirectoryQuery,
  DirectoryStatus,
  DirectoryTeamsPage,
} from "./types";

export const fetchDirectoryStatus = (signal?: AbortSignal) =>
  getRequest<DirectoryStatus>("/directory/status", "directory", signal);

export function fetchDirectory(q: DirectoryQuery, signal?: AbortSignal) {
  const params = new URLSearchParams({
    offset: String(q.offset),
    limit: String(q.limit),
    seed: q.seed,
    q: q.query,
    tab: q.tab,
  });
  for (const v of q.interests) params.append("interest", v);
  for (const v of q.paces) params.append("pace", v);
  for (const v of q.teammates) params.append("teammates", String(v));
  for (const v of q.roles) params.append("role", v);
  for (const v of q.companies) params.append("company", v);
  return getRequest<DirectoryPage>(`/directory?${params}`, "directory", signal);
}

export const fetchDirectoryMember = (userId: string, signal?: AbortSignal) =>
  getRequest<DirectoryMember>(
    `/directory/${encodeURIComponent(userId)}`,
    "directory member",
    signal,
  );

export const fetchDirectoryTeams = (
  query: string,
  offset: number,
  signal?: AbortSignal,
) =>
  getRequest<DirectoryTeamsPage>(
    `/directory/teams?${new URLSearchParams({ q: query, offset: String(offset) })}`,
    "teams",
    signal,
  );

export const fetchMyDirectoryProfile = (signal?: AbortSignal) =>
  getRequest<DirectoryMe>("/directory/me", "directory profile", signal);

export const saveMyDirectoryProfile = (input: DirectoryProfileInput) =>
  putRequest<DirectoryMe>("/directory/me", input, "directory profile");

export const setMyDirectoryHidden = (hidden: boolean) =>
  putRequest<DirectoryMe>("/directory/me/hidden", { hidden }, "directory card");

export const markDirectoryWelcomed = () =>
  postRequest<null>("/directory/me/welcomed", {}, "directory");

export const connectWith = (userId: string, note: string) =>
  postRequest<DirectoryMember>(
    `/directory/${encodeURIComponent(userId)}/connect`,
    { note },
    "connect request",
  );

export const acceptConnection = (connectionId: string) =>
  postRequest<DirectoryMember>(
    `/directory/connections/${encodeURIComponent(connectionId)}/accept`,
    {},
    "connect request",
  );

export const declineConnection = (connectionId: string) =>
  postRequest<null>(
    `/directory/connections/${encodeURIComponent(connectionId)}/decline`,
    {},
    "connect request",
  );

export const removeConnection = (connectionId: string) =>
  deleteRequest<null>(
    `/directory/connections/${encodeURIComponent(connectionId)}`,
    "connection",
  );

export const setMemberHidden = (userId: string, hidden: boolean) =>
  putRequest<null>(
    `/directory/${encodeURIComponent(userId)}/hidden`,
    { hidden },
    "directory member",
  );

export const fetchDirectoryBooth = (sponsorId: string, signal?: AbortSignal) =>
  getRequest<DirectoryBooth>(
    `/directory/sponsors/${encodeURIComponent(sponsorId)}`,
    "sponsor booth",
    signal,
  );

export function setBoothShared(sponsorId: string, shared: boolean) {
  const path = `/directory/sponsors/${encodeURIComponent(sponsorId)}/share`;
  return shared
    ? putRequest<DirectoryBooth>(path, {}, "profile share")
    : deleteRequest<DirectoryBooth>(path, "profile share");
}
