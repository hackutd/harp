import { getRequest, postRequest } from "@/shared/lib/api";
import type { PrintJob } from "@/shared/lib/prints";
import { uploadPhotoToSignedURL } from "@/shared/photo";
import type { ApiResponse } from "@/types";

import type { CreatePrintJobPayload, PrintsPageData } from "./types";

type JobResponse = ApiResponse<{ job: PrintJob }>;

export async function fetchPrintsPage(
  signal?: AbortSignal,
): Promise<ApiResponse<PrintsPageData>> {
  return getRequest<PrintsPageData>("/prints", "3D prints", signal);
}

/**
 * PUTs a body to a signed URL, reporting how much of it has gone up, which
 * fetch can't. Resolves to the status, 0 when the request never got through.
 */
function putWithProgress(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<number> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => resolve(0);
    xhr.send(body);
  });
}

/**
 * Uploads an STL straight to storage and returns the path to send the print
 * with. It goes up gzipped, 3-12x smaller, and storage keeps the exact file
 * inside. The signed URL fixes the content type, encoding and size range, so
 * those headers have to match what the server signed. The picture of the
 * model goes up beside it for the print's card; a print goes without one if
 * that upload fails.
 */
export async function uploadStl(
  file: File,
  picture: Blob | null,
  maxBytes: number,
  onProgress: (fraction: number) => void,
): Promise<ApiResponse<{ file_path: string }>> {
  const urlRes = await postRequest<{
    upload_url: string;
    file_path: string;
    preview_upload_url: string;
  }>("/prints/upload-url", {}, "upload link");
  if (urlRes.status !== 200 || !urlRes.data) {
    return { status: urlRes.status, error: urlRes.error };
  }
  const { upload_url, file_path, preview_upload_url } = urlRes.data;
  try {
    const zipped = await new Response(
      file.stream().pipeThrough(new CompressionStream("gzip")),
    ).blob();
    const [status] = await Promise.all([
      putWithProgress(
        upload_url,
        zipped,
        {
          "Content-Type": "model/stl",
          "Content-Encoding": "gzip",
          "x-goog-content-length-range": `0,${maxBytes}`,
        },
        onProgress,
      ),
      picture &&
        uploadPhotoToSignedURL(
          preview_upload_url,
          new File([picture], "preview.png", { type: "image/png" }),
        ),
    ]);
    if (status < 200 || status >= 300) {
      return {
        status: status || 500,
        error: status
          ? `The upload failed (${status}). Please try again.`
          : "The upload didn't go through. Check your connection and try again.",
      };
    }
    return { status: 200, data: { file_path } };
  } catch (error) {
    return {
      status: 500,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

/** The picture of a team's print, cached for good under its version. */
export function printPreviewPath(job: PrintJob): string {
  return `/prints/${job.id}/preview?v=${job.file_version}`;
}

export async function createPrintJob(
  payload: CreatePrintJobPayload,
): Promise<JobResponse> {
  return postRequest("/prints", payload, "3D print");
}

export async function replacePrintFile(
  id: string,
  file_path: string,
  file_name: string,
  message: string,
): Promise<JobResponse> {
  return postRequest(
    `/prints/${id}/file`,
    { file_path, file_name, message },
    "3D print",
  );
}

/** Answers the desk's request for changes in words, keeping the file. */
export async function replyPrintJob(
  id: string,
  message: string,
): Promise<JobResponse> {
  return postRequest(`/prints/${id}/reply`, { message }, "reply");
}

export async function cancelPrintJob(id: string): Promise<JobResponse> {
  return postRequest(`/prints/${id}/cancel`, {}, "3D print");
}
