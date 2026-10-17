import { describe, expect, it } from "vitest";

import { isLightOnTransparent } from "./logo-image";

const pixels = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());

const WHITE = [255, 255, 255, 255];
const NAVY = [20, 30, 80, 255];
const CLEAR = [0, 0, 0, 0];

describe("isLightOnTransparent", () => {
  it("flags a white logo on transparency", () => {
    expect(isLightOnTransparent(pixels(WHITE, CLEAR, CLEAR, WHITE))).toBe(true);
  });

  it("leaves a dark logo on transparency on white", () => {
    expect(isLightOnTransparent(pixels(NAVY, CLEAR, CLEAR, NAVY))).toBe(false);
  });

  it("leaves a logo with its own opaque background alone", () => {
    expect(isLightOnTransparent(pixels(WHITE, WHITE, WHITE, NAVY))).toBe(false);
  });

  it("ignores fully transparent images", () => {
    expect(isLightOnTransparent(pixels(CLEAR, CLEAR))).toBe(false);
  });
});
