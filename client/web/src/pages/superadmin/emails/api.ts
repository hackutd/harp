import {
  buildUrl,
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type {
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
