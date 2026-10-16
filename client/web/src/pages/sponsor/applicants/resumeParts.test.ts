import { beforeEach, describe, expect, it } from "vitest";

import {
  loadDownloadedParts,
  resumeParts,
  saveDownloadedParts,
} from "./resumeParts";

describe("resumeParts", () => {
  it("splits into parts of the size, the last one short", () => {
    expect(resumeParts(450, 200)).toEqual([
      { number: 1, first: 1, last: 200 },
      { number: 2, first: 201, last: 400 },
      { number: 3, first: 401, last: 450 },
    ]);
  });

  it("is one part when everything fits", () => {
    expect(resumeParts(200, 200)).toEqual([{ number: 1, first: 1, last: 200 }]);
    expect(resumeParts(1, 200)).toEqual([{ number: 1, first: 1, last: 1 }]);
  });

  it("is empty with nothing to download", () => {
    expect(resumeParts(0, 200)).toEqual([]);
    expect(resumeParts(10, 0)).toEqual([]);
  });
});

describe("downloaded parts", () => {
  beforeEach(() => sessionStorage.clear());

  it("round-trips per query and forgets an emptied tally", () => {
    saveDownloadedParts("a=1", new Set([3, 1]));
    expect([...loadDownloadedParts("a=1")]).toEqual([1, 3]);
    expect(loadDownloadedParts("b=2").size).toBe(0);

    saveDownloadedParts("a=1", new Set());
    expect(sessionStorage.getItem("sponsor-resume-parts:a=1")).toBeNull();
  });

  it("ignores garbage in storage", () => {
    sessionStorage.setItem("sponsor-resume-parts:x", "{not json");
    expect(loadDownloadedParts("x").size).toBe(0);
    sessionStorage.setItem("sponsor-resume-parts:y", '["1", 2.5, 3]');
    expect([...loadDownloadedParts("y")]).toEqual([3]);
  });
});
