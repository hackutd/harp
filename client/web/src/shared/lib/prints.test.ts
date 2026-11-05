import { describe, expect, it } from "vitest";

import {
  bedFit,
  finishAt,
  formatDuration,
  formatSize,
  messageThread,
  type PrintJob,
  printStatusLine,
  queueText,
  readStl,
  type Size3,
  startEstimate,
} from "./prints";
import { makePrintJob } from "./prints.fixtures";

function binaryStl(header: string, tris: number[][][]): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + 50 * tris.length);
  const view = new DataView(buffer);
  new TextEncoder().encode(header).forEach((b, i) => view.setUint8(i, b));
  view.setUint32(80, tris.length, true);
  tris.forEach((tri, t) =>
    tri.forEach((vert, v) =>
      vert.forEach((f, c) =>
        view.setFloat32(84 + t * 50 + 12 + v * 12 + c * 4, f, true),
      ),
    ),
  );
  return buffer;
}

const ascii = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

const tri = [
  [0, 0, 0],
  [40, 0, 0],
  [0, 20, 10],
];

describe("readStl", () => {
  it("reads a binary STL", () => {
    expect(readStl(binaryStl("", [tri]))).toEqual({
      triangles: 1,
      size: [40, 20, 10],
    });
  });

  it("reads a binary STL whose header starts with solid", () => {
    expect(readStl(binaryStl("solid part", [tri, tri]))?.triangles).toBe(2);
  });

  it("reads an ASCII STL", () => {
    const text = `solid x
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 12.5 0 0
      vertex 0 4 25
    endloop
  endfacet
endsolid x`;
    expect(readStl(ascii(text))).toEqual({ triangles: 1, size: [12.5, 4, 25] });
  });

  it.each([
    ["empty", new ArrayBuffer(0)],
    ["not an STL", ascii("PK zip file")],
    ["truncated binary", binaryStl("", [tri, tri]).slice(0, 120)],
    ["ASCII without vertices", ascii("solid x\nendsolid x")],
    ["ASCII with a bad number", ascii("solid x\nvertex 1 two 3\n")],
  ])("refuses %s", (_, buffer) => {
    expect(readStl(buffer)).toBeNull();
  });
});

describe("bedFit", () => {
  const bed = { x: 256, y: 256, z: 200 };
  it.each<[Size3, string]>([
    [[100, 50, 20], "fits"],
    [[250, 20, 210], "fits"], // lay it on its side
    [[300, 10, 10], "too_big"],
    [[256, 256, 256], "too_big"],
    [[3, 2, 0.5], "tiny"],
  ])("%j is %s", (size, want) => {
    expect(bedFit(size, bed)).toBe(want);
  });
});

describe("formatting", () => {
  it("formats sizes to a tenth of a millimetre", () => {
    expect(formatSize([82, 40.04, 15.25])).toBe("82 × 40 × 15.3 mm");
  });

  it.each([
    [45, "45m"],
    [60, "1h"],
    [95, "1h 35m"],
  ])("%i minutes is %s", (minutes, want) => {
    expect(formatDuration(minutes)).toBe(want);
  });

  it.each([
    [null, "Next in line"],
    [0, "Next in line"],
    [1, "1 print ahead of yours"],
    [4, "4 prints ahead of yours"],
  ])("queue position %s", (position, want) => {
    expect(queueText(position)).toBe(want);
  });

  it("works out when a print should finish", () => {
    const job = {
      started_at: "2026-11-07T20:00:00Z",
      est_minutes: 90,
    } as PrintJob;
    expect(finishAt(job)?.toISOString()).toBe("2026-11-07T21:30:00.000Z");
    expect(finishAt({ ...job, started_at: null })).toBeNull();
  });
});

describe("printStatusLine", () => {
  const job = (over: Partial<PrintJob>) =>
    ({ status: "pending", queue_position: null, ...over }) as PrintJob;

  it.each<[Partial<PrintJob>, string]>([
    [{ status: "pending" }, "In review"],
    [{ status: "queued", queue_position: 2 }, "2 prints ahead of yours"],
    [
      {
        status: "printing",
        started_at: "2026-11-07T20:00:00Z",
        est_minutes: 90,
      },
      "Printing, done around 3:30 PM",
    ],
    [{ status: "printing" }, "Printing"],
    [{ status: "ready" }, "Ready for pickup"],
  ])("%j reads %s", (over, want) => {
    expect(printStatusLine(job(over))).toBe(want);
  });
});

describe("startEstimate", () => {
  const now = Date.parse("2026-11-07T20:00:00Z");
  const queued = (est?: string) =>
    ({ status: "queued", queue_position: 2, est_start_at: est }) as PrintJob;

  it("gives the clock and a wait in five-minute steps", () => {
    const at = "2026-11-07T21:22:00Z";
    const clock = new Date(at).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    expect(startEstimate(queued(at), now)).toBe(
      `Should start around ${clock}, in about 1h 20m.`,
    );
    expect(printStatusLine(queued(at), now)).toBe(
      `2 prints ahead of yours · starts around ${clock}`,
    );
  });

  it("says any minute once it's close", () => {
    const soon = "2026-11-07T20:03:00Z";
    expect(startEstimate(queued(soon), now)).toBe("Should start any minute.");
    expect(printStatusLine(queued(soon), now)).toBe(
      "2 prints ahead of yours · starting soon",
    );
  });

  it("says nothing without an estimate", () => {
    expect(startEstimate(queued(), now)).toBeNull();
    expect(printStatusLine(queued(), now)).toBe("2 prints ahead of yours");
  });
});

describe("messageThread", () => {
  const ask = { staff_message: "Too thin", team_message: "It's 2 mm" };

  it("puts the team's reply last once it sent the print back to review", () => {
    expect(
      messageThread(makePrintJob({ status: "pending", ...ask })).map(
        (m) => m.from,
      ),
    ).toEqual(["desk", "team"]);
  });

  it("puts the desk last when it answered the reply", () => {
    expect(
      messageThread(makePrintJob({ status: "changes_requested", ...ask })).map(
        (m) => m.from,
      ),
    ).toEqual(["team", "desk"]);
  });

  it("leaves out whoever said nothing", () => {
    expect(
      messageThread(makePrintJob({ status: "queued", team_message: "Hi" })),
    ).toEqual([{ from: "team", text: "Hi" }]);
    expect(messageThread(makePrintJob())).toEqual([]);
  });
});
