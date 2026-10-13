import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";

import type {
  DirectoryMe,
  DirectoryMember,
  DirectoryProfileInput,
  DirectoryStatus,
} from "./types";

export const fetchDirectoryStatus = (signal?: AbortSignal) =>
  getRequest<DirectoryStatus>("/directory/status", "directory", signal);

export const fetchDirectory = (signal?: AbortSignal) =>
  getRequest<{ members: DirectoryMember[] }>("/directory", "directory", signal);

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
