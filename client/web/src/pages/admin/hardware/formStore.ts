import { createSchemaStore } from "@/pages/superadmin/application/createSchemaStore";

import { fetchHardwareRequestSchema, saveHardwareRequestSchema } from "./api";

export const useHardwareFormStore = createSchemaStore({
  fetchSchema: fetchHardwareRequestSchema,
  saveSchema: saveHardwareRequestSchema,
  savedMessage: "Hardware request form saved",
});
