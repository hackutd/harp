// Centralized API client - all HTTP requests go through here

import { toast } from "sonner";

import type { ApiResponse } from "@/types";

const API_VERSION = "/v1";

export function buildUrl(endpoint: string): string {
  return `${API_VERSION}${endpoint}`;
}

// The verb names the fallback error when the server sends no message.
async function request<T>(
  method: string,
  verb: string,
  endpoint: string,
  body: unknown,
  errorContext?: string,
  signal?: AbortSignal,
): Promise<ApiResponse<T>> {
  try {
    const response = await fetch(`${buildUrl(endpoint)}`, {
      method,
      credentials: "include", // cookies for SuperTokens session
      headers: {
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

    const json = await response.json().catch(() => null);

    return {
      status: response.status,
      data: response.ok ? json?.data : undefined,
      error: !response.ok
        ? json?.error || `Failed to ${verb} ${errorContext || endpoint}`
        : undefined,
      fields:
        !response.ok && Array.isArray(json?.fields) ? json.fields : undefined,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { status: 0, error: "Request aborted" };
    }
    return {
      status: 500,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

export const getRequest = <T>(
  endpoint: string,
  errorContext?: string,
  signal?: AbortSignal,
) => request<T>("GET", "fetch", endpoint, undefined, errorContext, signal);

export const postRequest = <T>(
  endpoint: string,
  body: unknown,
  errorContext?: string,
  signal?: AbortSignal,
) => request<T>("POST", "post", endpoint, body, errorContext, signal);

export const putRequest = <T>(
  endpoint: string,
  body: unknown,
  errorContext?: string,
  signal?: AbortSignal,
) => request<T>("PUT", "update", endpoint, body, errorContext, signal);

export const patchRequest = <T>(
  endpoint: string,
  body: unknown,
  errorContext?: string,
  signal?: AbortSignal,
) => request<T>("PATCH", "update", endpoint, body, errorContext, signal);

export const deleteRequest = <T>(
  endpoint: string,
  errorContext?: string,
  signal?: AbortSignal,
  body?: unknown,
) => request<T>("DELETE", "delete", endpoint, body, errorContext, signal);

/**
 * Requests a download and drops it as soon as the headers arrive. A plain
 * download link can't show the server's error (the browser just saves a
 * failed file), so check first and only then hand the link to the browser.
 */
export async function checkDownload(url: string): Promise<ApiResponse<null>> {
  const controller = new AbortController();
  try {
    const response = await fetch(url, {
      credentials: "include", // cookies for SuperTokens session
      signal: controller.signal,
    });
    if (response.ok) return { status: response.status };
    const json = await response.json().catch(() => null);
    return {
      status: response.status,
      error: json?.error || "The download failed. Please try again.",
    };
  } catch (error) {
    return {
      status: 500,
      error: error instanceof Error ? error.message : "Network error",
    };
  } finally {
    controller.abort();
  }
}

/** Fetches a file's bytes, to show in the page rather than save. */
export async function getBuffer(
  endpoint: string,
  signal?: AbortSignal,
): Promise<ApiResponse<ArrayBuffer>> {
  try {
    const response = await fetch(buildUrl(endpoint), {
      credentials: "include", // cookies for SuperTokens session
      signal,
    });
    if (!response.ok) {
      const json = await response.json().catch(() => null);
      return {
        status: response.status,
        error: json?.error || "The file couldn't be loaded.",
      };
    }
    return { status: response.status, data: await response.arrayBuffer() };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { status: 0, error: "Request aborted" };
    }
    return {
      status: 500,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

/**
 * Fetches a small file whole and saves it as `fileName`, so the caller can
 * show progress until it is ready and the server's error if it fails. Large
 * files should go through checkDownload and a plain link instead.
 */
export async function downloadFile(
  url: string,
  fileName: string,
): Promise<ApiResponse<null>> {
  try {
    const response = await fetch(url, {
      credentials: "include", // cookies for SuperTokens session
    });
    if (!response.ok) {
      const json = await response.json().catch(() => null);
      return {
        status: response.status,
        error: json?.error || "The download failed. Please try again.",
      };
    }
    const objectURL = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = objectURL;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(objectURL);
    return { status: response.status };
  } catch (error) {
    return {
      status: 500,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

/**
 * Display error toast to user
 */
export function errorAlert(res: ApiResponse, customMessage?: string): void {
  const message = customMessage || res.error || "An unexpected error occurred";
  toast.error(message);
}

/**
 * Response type for email auth method check
 */
interface CheckEmailResponse {
  exists: boolean;
  auth_method?: "passwordless" | "google";
}

/**
 * Check if an email exists and get its auth method
 */
export async function checkEmailAuthMethod(
  email: string,
): Promise<ApiResponse<CheckEmailResponse>> {
  return getRequest<CheckEmailResponse>(
    `/auth/check-email?email=${encodeURIComponent(email)}`,
    "email check",
  );
}
