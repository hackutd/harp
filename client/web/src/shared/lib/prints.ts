import type { HardwareRequestMember } from "./hardware";

// Types and helpers for 3D prints, shared by the hacker page and the print
// desk. Field names match the API (snake_case).

export type PrintJobStatus =
  | "pending"
  | "changes_requested"
  | "rejected"
  | "cancelled"
  | "queued"
  | "printing"
  | "ready"
  | "picked_up";

/** x, y, z in millimetres. */
export type Size3 = [number, number, number];

export interface PrintJob {
  id: string;
  requester_id: string | null;
  team_id: string | null;
  team_name: string | null;
  status: PrintJobStatus;
  file_name: string;
  /** Names the uploaded file; a ?v of it lets the browser cache the STL. */
  file_version: string;
  triangles: number;
  size_mm: Size3;
  copies: number;
  responses: Record<string, unknown>;
  /** The desk's last word: what to fix, why not, or why it's retried. */
  staff_message: string;
  /** The team's typed answer to a request for changes; a re-upload clears it. */
  team_message: string;
  /** Organizers only. */
  decided_by_email?: string | null;
  decided_at: string | null;
  printer_id: string | null;
  printer_name: string | null;
  est_minutes: number | null;
  started_at: string | null;
  finished_at: string | null;
  picked_up_at: string | null;
  /** Queued prints ahead of this one; null unless queued. */
  queue_position: number | null;
  /**
   * When a queued print should start, estimated from the queue. The team's
   * page only, and absent when no printer is in service.
   */
  est_start_at?: string;
  created_at: string;
  updated_at: string;
  members: HardwareRequestMember[];
}

export interface PrintBed {
  x: number;
  y: number;
  z: number;
}

export interface Printer {
  id: string;
  name: string;
  offline: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export const PRINT_STATUS_LABELS: Record<PrintJobStatus, string> = {
  pending: "In review",
  changes_requested: "Needs changes",
  rejected: "Not printed",
  cancelled: "Cancelled",
  queued: "In the queue",
  printing: "Printing",
  ready: "Ready for pickup",
  picked_up: "Picked up",
};

const ACTIVE: PrintJobStatus[] = [
  "pending",
  "changes_requested",
  "queued",
  "printing",
  "ready",
];

/** Still in motion: counts toward the per-hacker limit. */
export function isActivePrint(job: PrintJob): boolean {
  return ACTIVE.includes(job.status);
}

export interface PrintMessage {
  from: "desk" | "team";
  text: string;
}

/**
 * The desk's message and the team's, oldest first. Only the latest of each is
 * kept, and the team spoke last exactly when its reply put the print back in
 * review; any later desk move that writes a message takes it out of review.
 */
export function messageThread(job: PrintJob): PrintMessage[] {
  const desk: PrintMessage = { from: "desk", text: job.staff_message };
  const team: PrintMessage = { from: "team", text: job.team_message };
  const thread = job.status === "pending" ? [desk, team] : [team, desk];
  return thread.filter((m) => m.text);
}

/** When a running print should finish, from the desk's estimate. */
export function finishAt(job: PrintJob): Date | null {
  if (!job.started_at || job.est_minutes == null) return null;
  return new Date(
    new Date(job.started_at).getTime() + job.est_minutes * 60_000,
  );
}

export function queueText(position: number | null): string {
  if (!position) return "Next in line";
  return `${position} ${position === 1 ? "print" : "prints"} ahead of yours`;
}

function mm(n: number): string {
  return String(Math.round(n * 10) / 10);
}

function clock(date: Date): string {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * When a queued print should start, as a sentence: the clock and a rounded
 * wait. Null without an estimate.
 */
export function startEstimate(
  job: PrintJob,
  now: number = Date.now(),
): string | null {
  if (!job.est_start_at) return null;
  const at = new Date(job.est_start_at);
  const minutes = (at.getTime() - now) / 60_000;
  if (minutes < 5) return "Should start any minute.";
  // It's an estimate: say it in five-minute steps.
  const wait = formatDuration(Math.round(minutes / 5) * 5);
  return `Should start around ${clock(at)}, in about ${wait}.`;
}

/** One line on where a print stands, for lists that have no room for more. */
export function printStatusLine(
  job: PrintJob,
  now: number = Date.now(),
): string {
  if (job.status === "queued") {
    const ahead = queueText(job.queue_position);
    if (!job.est_start_at) return ahead;
    const at = new Date(job.est_start_at);
    return at.getTime() - now < 5 * 60_000
      ? `${ahead} · starting soon`
      : `${ahead} · starts around ${clock(at)}`;
  }
  const done = finishAt(job);
  if (job.status === "printing" && done) {
    return `Printing, done around ${clock(done)}`;
  }
  return PRINT_STATUS_LABELS[job.status];
}

/** "82 × 40 × 15 mm". */
export function formatSize(size: Size3): string {
  return `${size.map(mm).join(" × ")} mm`;
}

/** "1h 30m", "45m". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export type BedFit = "fits" | "too_big" | "tiny";

// Under this on every side, a model was most likely exported in inches.
const TINY_MM = 10;

/**
 * Whether a model fits the bed. The desk can turn a model on its side, so the
 * sides are compared largest to largest.
 */
export function bedFit(size: Size3, bed: PrintBed): BedFit {
  const model = [...size].sort((a, b) => b - a);
  const plate = [bed.x, bed.y, bed.z].sort((a, b) => b - a);
  if (model.some((side, i) => side > plate[i])) return "too_big";
  if (model[0] < TINY_MM) return "tiny";
  return "fits";
}

/**
 * Reads an STL's triangle count and bounding box, the way the server does, or
 * null when it isn't a valid STL. Binary is recognised by its length first,
 * since some exporters start a binary header with "solid".
 */
export function readStl(
  buffer: ArrayBuffer,
): { triangles: number; size: Size3 } | null {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number, z: number): boolean => {
    const p = [x, y, z];
    if (!p.every(Number.isFinite)) return false;
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], p[c]);
      max[c] = Math.max(max[c], p[c]);
    }
    return true;
  };
  const size = (): Size3 => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];

  if (buffer.byteLength >= 84) {
    const view = new DataView(buffer);
    const n = view.getUint32(80, true);
    if (n > 0 && buffer.byteLength === 84 + 50 * n) {
      for (let t = 0; t < n; t++) {
        for (let v = 0; v < 3; v++) {
          const at = 84 + t * 50 + 12 + v * 12;
          const ok = add(
            view.getFloat32(at, true),
            view.getFloat32(at + 4, true),
            view.getFloat32(at + 8, true),
          );
          if (!ok) return null;
        }
      }
      return { triangles: n, size: size() };
    }
  }

  const text = new TextDecoder().decode(buffer);
  if (!text.trimStart().startsWith("solid")) return null;
  let vertices = 0;
  for (const line of text.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields[0] !== "vertex") continue;
    if (fields.length !== 4) return null;
    const [x, y, z] = fields.slice(1).map(Number);
    if (!add(x, y, z)) return null;
    vertices++;
  }
  if (vertices === 0 || vertices % 3 !== 0) return null;
  return { triangles: vertices / 3, size: size() };
}
