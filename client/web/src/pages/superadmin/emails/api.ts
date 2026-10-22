import { uploadResumeToSignedURL } from "@/pages/hacker/apply/api";
import {
  buildUrl,
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import { MAX_PHOTO_SIZE_BYTES, uploadPhotoToSignedURL } from "@/shared/photo";
import type { ApiResponse } from "@/types";

import type {
  EmailAttachment,
  EmailAudience,
  EmailAudienceResponse,
  EmailDraft,
  EmailPreview,
  EmailSendFailuresResponse,
  EmailSendListResponse,
  EmailTemplateListResponse,
  EmailTemplateResponse,
  EmailTemplateVersionsResponse,
  SendEmailPayload,
  SendEmailResponse,
  TestEmailResponse,
} from "./types";

const BASE = "/superadmin/emails";

export async function fetchEmailTemplates(
  signal?: AbortSignal,
): Promise<ApiResponse<EmailTemplateListResponse>> {
  return getRequest<EmailTemplateListResponse>(
    `${BASE}/templates`,
    "email templates",
    signal,
  );
}

export async function fetchEmailTemplate(
  key: string,
  signal?: AbortSignal,
): Promise<ApiResponse<EmailTemplateResponse>> {
  return getRequest<EmailTemplateResponse>(
    `${BASE}/templates/${encodeURIComponent(key)}`,
    "email template",
    signal,
  );
}

export async function createEmailTemplate(
  name: string,
): Promise<ApiResponse<EmailTemplateResponse>> {
  return postRequest<EmailTemplateResponse>(
    `${BASE}/templates`,
    { name },
    "email",
  );
}

export async function saveEmailTemplate(
  key: string,
  draft: EmailDraft,
): Promise<ApiResponse<EmailTemplateResponse>> {
  return putRequest<EmailTemplateResponse>(
    `${BASE}/templates/${encodeURIComponent(key)}`,
    draft,
    "email template",
  );
}

export async function deleteEmailTemplate(
  key: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    `${BASE}/templates/${encodeURIComponent(key)}`,
    "email",
  );
}

export async function fetchEmailTemplateVersions(
  key: string,
  signal?: AbortSignal,
): Promise<ApiResponse<EmailTemplateVersionsResponse>> {
  return getRequest<EmailTemplateVersionsResponse>(
    `${BASE}/templates/${encodeURIComponent(key)}/versions`,
    "email history",
    signal,
  );
}

export async function previewEmail(
  key: string,
  draft: EmailDraft,
  signal?: AbortSignal,
): Promise<ApiResponse<EmailPreview>> {
  return postRequest<EmailPreview>(
    `${BASE}/preview`,
    { key, ...draft },
    "email preview",
    signal,
  );
}

export async function sendTestEmail(
  key: string,
  draft: EmailDraft,
): Promise<ApiResponse<TestEmailResponse>> {
  return postRequest<TestEmailResponse>(
    `${BASE}/test`,
    { key, ...draft },
    "test email",
  );
}

interface ImageUploadResponse {
  upload_url: string;
  url: string;
}

interface AttachmentUploadResponse {
  upload_url: string;
  attachment: EmailAttachment;
}

export const EMAIL_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif"];
// Must match what the backend signs: images up to 2 MB, PDFs up to 5 MB.
export const MAX_EMAIL_PDF_BYTES = 5 * 1024 * 1024;

/** Uploads an image for an email and returns the URL it is served from. */
export async function uploadEmailImage(
  file: File,
): Promise<{ url?: string; error?: string }> {
  if (!EMAIL_IMAGE_TYPES.includes(file.type)) {
    return {
      error: "Use a PNG, JPEG or GIF; some mail apps can't show other types.",
    };
  }
  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return { error: "Images can be at most 2 MB." };
  }
  const res = await postRequest<ImageUploadResponse>(
    `${BASE}/images/upload-url`,
    { content_type: file.type },
    "image upload",
  );
  if (res.status !== 200 || !res.data) return { error: res.error };
  const upload = await uploadPhotoToSignedURL(res.data.upload_url, file);
  if (upload.error) return { error: upload.error };
  return { url: res.data.url };
}

/** Uploads a PDF to attach to an email. */
export async function uploadEmailAttachment(
  file: File,
): Promise<{ attachment?: EmailAttachment; error?: string }> {
  if (file.type !== "application/pdf") {
    return { error: "Only PDFs can be attached." };
  }
  if (file.size > MAX_EMAIL_PDF_BYTES) {
    return { error: "Attachments can be at most 5 MB." };
  }
  const res = await postRequest<AttachmentUploadResponse>(
    `${BASE}/attachments/upload-url`,
    { filename: file.name },
    "attachment upload",
  );
  if (res.status !== 200 || !res.data) return { error: res.error };
  const upload = await uploadResumeToSignedURL(res.data.upload_url, file);
  if (upload.error) return { error: upload.error };
  return { attachment: res.data.attachment };
}

export async function previewAudience(
  templateKey: string,
  audience: EmailAudience,
  signal?: AbortSignal,
): Promise<ApiResponse<EmailAudienceResponse>> {
  return postRequest<EmailAudienceResponse>(
    `${BASE}/audience`,
    { template_key: templateKey, audience },
    "audience",
    signal,
  );
}

/** A download link for everyone a filtered audience reaches. */
export function audienceExportUrl(audience: EmailAudience): string {
  return buildUrl(
    `${BASE}/audience/export.csv?${new URLSearchParams({ audience: JSON.stringify(audience) })}`,
  );
}

export async function sendEmail(
  payload: SendEmailPayload,
): Promise<ApiResponse<SendEmailResponse>> {
  return postRequest<SendEmailResponse>(`${BASE}/sends`, payload, "email");
}

export async function fetchEmailSends(
  signal?: AbortSignal,
): Promise<ApiResponse<EmailSendListResponse>> {
  return getRequest<EmailSendListResponse>(
    `${BASE}/sends`,
    "send history",
    signal,
  );
}

export async function fetchEmailSendFailures(
  sendID: string,
  signal?: AbortSignal,
): Promise<ApiResponse<EmailSendFailuresResponse>> {
  return getRequest<EmailSendFailuresResponse>(
    `${BASE}/sends/${sendID}/failures`,
    "failed recipients",
    signal,
  );
}
