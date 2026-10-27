import { buildSchemaResolver } from "@/shared/lib/schema-utils";
import type { ApplicationSchemaField } from "@/types";

/**
 * Build the form resolver for the dynamic application_schema. The schema is
 * rebuilt per validation pass so conditional questions (show_if / required_if)
 * are judged against the answers on screen.
 */
export function buildApplicationResolver(fields: ApplicationSchemaField[]) {
  // Required questions still gate Continue; outdated choices only gate Submit.
  return buildSchemaResolver(fields, { enforceOptions: false });
}
