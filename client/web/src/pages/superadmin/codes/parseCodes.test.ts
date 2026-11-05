import { describe, expect, it } from "vitest";

import { parseCodes } from "./parseCodes";

describe("parseCodes", () => {
  it.each([
    [
      "a CSV with a header and CRLF",
      "code\r\nCOMM-1\r\nCOMM-2\r\n",
      ["COMM-1", "COMM-2"],
    ],
    ["a pasted list with blanks and repeats", "A\n\n  B  \nA\n", ["A", "B"]],
    [
      "the first column of a wider CSV",
      'Code,Note\n"X-1",gift\nX-2,',
      ["X-1", "X-2"],
    ],
    ["nothing", "\n\n", []],
  ])("reads %s", (_, text, want) => {
    expect(parseCodes(text)).toEqual(want);
  });
});
