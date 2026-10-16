import { getRequest, putRequest } from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

interface TravelRSVPSchemaResponse {
  fields: ApplicationSchemaField[];
}

export async function fetchTravelRSVPSchema(
  signal?: AbortSignal,
): Promise<ApiResponse<TravelRSVPSchemaResponse>> {
  return getRequest<TravelRSVPSchemaResponse>(
    "/superadmin/settings/travel-rsvp-schema",
    "travel RSVP schema",
    signal,
  );
}

export async function saveTravelRSVPSchema(
  fields: ApplicationSchemaField[],
): Promise<ApiResponse<TravelRSVPSchemaResponse>> {
  return putRequest<TravelRSVPSchemaResponse>(
    "/superadmin/settings/travel-rsvp-schema",
    { fields },
    "travel RSVP schema",
  );
}
