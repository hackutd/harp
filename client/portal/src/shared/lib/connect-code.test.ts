import { describe, expect, it } from "vitest";

import {
  parseScanned,
  rememberConnectPath,
  scannedUserId,
  takeConnectPath,
} from "./connect-code";

const ID = "6f1c2a4e-8d3b-4f5a-9c7e-1b2d3e4f5a6b";

describe("parseScanned", () => {
  it.each([
    [ID, { kind: "user", id: ID }],
    [`  ${ID}\n`, { kind: "user", id: ID }],
    [`https://harp.hackutd.co/u/${ID}`, { kind: "user", id: ID }],
    [`https://harp-staging.hackutd.co/u/${ID}/`, { kind: "user", id: ID }],
    [`https://harp.hackutd.co/s/${ID}`, { kind: "booth", id: ID }],
    [`http://localhost:3000/s/${ID}?utm=x`, { kind: "booth", id: ID }],
  ])("reads %s", (text, want) => {
    expect(parseScanned(text)).toEqual(want);
  });

  it.each([
    "",
    "not a code",
    "user-123",
    `https://harp.hackutd.co/x/${ID}`,
    `https://harp.hackutd.co/u/${ID}/extra`,
    `https://harp.hackutd.co/u/not-a-uuid`,
    `/u/${ID}`,
  ])("rejects %j", (text) => {
    expect(parseScanned(text)).toBeNull();
  });
});

describe("scannedUserId", () => {
  it("takes the ID from a person link and passes anything else through", () => {
    expect(scannedUserId(`https://harp.hackutd.co/u/${ID}`)).toBe(ID);
    expect(scannedUserId(` ${ID} `)).toBe(ID);
    expect(scannedUserId(" legacy-code ")).toBe("legacy-code");
  });
});

describe("connect return path", () => {
  it("returns a remembered path once", () => {
    rememberConnectPath(`/u/${ID}`, 1_000);
    expect(takeConnectPath(2_000)).toBe(`/u/${ID}`);
    expect(takeConnectPath(2_000)).toBeNull();
  });

  it("ignores paths that aren't connect codes", () => {
    rememberConnectPath("/app/profile", 1_000);
    expect(takeConnectPath(2_000)).toBeNull();
  });

  it("drops a stale path", () => {
    rememberConnectPath(`/s/${ID}`, 0);
    expect(takeConnectPath(2 * 60 * 60 * 1000)).toBeNull();
  });
});
