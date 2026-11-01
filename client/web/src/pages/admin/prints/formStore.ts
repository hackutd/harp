import { createSchemaStore } from "@/pages/superadmin/application/createSchemaStore";

import { fetchPrintRequestSchema, savePrintRequestSchema } from "./api";

export const usePrintFormStore = createSchemaStore({
  fetchSchema: fetchPrintRequestSchema,
  saveSchema: savePrintRequestSchema,
  savedMessage: "3D print form saved",
});
