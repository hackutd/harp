import { getRequest, putRequest } from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

interface RSVPSchemaResponse {
  fields: ApplicationSchemaField[];
}

export async function fetchRSVPSchema(
  signal?: AbortSignal,
): Promise<ApiResponse<RSVPSchemaResponse>> {
  return getRequest<RSVPSchemaResponse>(
    "/superadmin/settings/rsvp-schema",
    "RSVP schema",
    signal,
  );
}

export async function saveRSVPSchema(
  fields: ApplicationSchemaField[],
): Promise<ApiResponse<RSVPSchemaResponse>> {
  return putRequest<RSVPSchemaResponse>(
    "/superadmin/settings/rsvp-schema",
    { fields },
    "RSVP schema",
  );
}
