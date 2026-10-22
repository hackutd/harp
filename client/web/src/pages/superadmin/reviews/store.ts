import { createApplicationsStore } from "@/pages/admin/applicants/createStore";

export const useReviewApplicationsStore = createApplicationsStore({
  defaultStatus: null,
  defaultSortBy: "accept_votes",
});
