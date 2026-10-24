import { createApplicationsStore } from "./createStore";

export const useApplicationsStore = createApplicationsStore({
  defaultStatus: null,
});
