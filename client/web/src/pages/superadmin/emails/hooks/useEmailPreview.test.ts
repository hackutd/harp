import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailDraft } from "../types";
import { DEBOUNCE_MS as PREVIEW_DEBOUNCE_MS } from "./useDebouncedRequest";
import { useEmailPreview } from "./useEmailPreview";

const emailsApi = vi.hoisted(() => ({ previewEmail: vi.fn() }));
vi.mock("../api", () => emailsApi);

function makeDraft(html: string): EmailDraft {
  return {
    name: "Accepted",
    subject: "Hi",
    html,
    from_name: "",
    reply_to: "",
    attach_qr: false,
    attachments: [],
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  emailsApi.previewEmail.mockImplementation(
    async (_key: string, draft: EmailDraft) => ({
      status: 200,
      data: { subject: "Hi", html: draft.html, problem: "" },
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useEmailPreview", () => {
  it("renders once typing pauses, not on every keystroke", async () => {
    const { result, rerender } = renderHook(
      ({ draft }) => useEmailPreview("decision_accepted", draft),
      { initialProps: { draft: makeDraft("<p>a</p>") } },
    );
    rerender({ draft: makeDraft("<p>ab</p>") });
    rerender({ draft: makeDraft("<p>abc</p>") });

    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS));

    expect(emailsApi.previewEmail).toHaveBeenCalledTimes(1);
    expect(result.current.preview?.html).toBe("<p>abc</p>");
  });

  it("never shows an older render after a newer draft", async () => {
    let resolveOld!: (v: unknown) => void;
    emailsApi.previewEmail.mockReturnValueOnce(
      new Promise((r) => (resolveOld = r)),
    );
    const { result, rerender } = renderHook(
      ({ draft }) => useEmailPreview("decision_accepted", draft),
      { initialProps: { draft: makeDraft("<p>old</p>") } },
    );
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS));

    rerender({ draft: makeDraft("<p>new</p>") });
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS));
    await act(async () => {
      resolveOld({
        status: 200,
        data: { subject: "Hi", html: "<p>old</p>", problem: "" },
      });
    });

    expect(result.current.preview?.html).toBe("<p>new</p>");
  });

  it("reports a failed request", async () => {
    emailsApi.previewEmail.mockResolvedValue({ status: 500, error: "down" });
    const { result } = renderHook(() =>
      useEmailPreview("decision_accepted", makeDraft("<p>a</p>")),
    );

    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS));

    expect(result.current.error).toBe("down");
  });
});
