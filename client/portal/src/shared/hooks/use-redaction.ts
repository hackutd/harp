import { useUserStore } from "@/shared/stores";

/**
 * Whether applicant identity should be hidden from the current viewer.
 *
 * True for admins, false for super admins and sponsors (sponsors recruit, so
 * they need names and links; the API already limits them to applicants who
 * agreed to share). Reads the same store the route guards check, which every
 * admin page has already populated by the time it renders. Fails closed: an
 * unresolved role redacts rather than flashing names on screen.
 */
export function useRedactApplicants(): boolean {
  const role = useUserStore((s) => s.user?.role);
  return role !== "super_admin" && role !== "sponsor";
}
