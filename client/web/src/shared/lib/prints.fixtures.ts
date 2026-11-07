import type { PrintJob } from "./prints";

/** A print job for tests, pending unless overridden. */
export function makePrintJob(overrides: Partial<PrintJob> = {}): PrintJob {
  return {
    id: "job-1",
    requester_id: "u1",
    team_id: null,
    team_name: null,
    status: "pending",
    file_name: "mount.stl",
    file_version: "0123456789abcdef0123456789abcdef",
    triangles: 1200,
    size_mm: [82, 40, 15],
    copies: 1,
    responses: {},
    staff_message: "",
    team_message: "",
    decided_at: null,
    printer_id: null,
    printer_name: null,
    est_minutes: null,
    started_at: null,
    finished_at: null,
    picked_up_at: null,
    queue_position: null,
    created_at: "2026-11-07T18:00:00Z",
    updated_at: "2026-11-07T18:00:00Z",
    members: [
      {
        user_id: "u1",
        email: "ada@test.com",
        first_name: "Ada",
        last_name: null,
        checked_in: true,
        license_collected_at: null,
        license_returned_at: null,
      },
    ],
    ...overrides,
  };
}
