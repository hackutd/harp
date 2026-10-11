import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useUserStore } from "@/shared/stores";
import type { UserRole } from "@/types";

import { useRedactApplicants } from "./use-redaction";

function setRole(role: UserRole | null) {
  useUserStore.setState({
    user: role
      ? {
          id: "user-1",
          email: "someone@test.com",
          role,
          theme: "light",
          createdAt: "2026-10-01T15:00:00Z",
          updatedAt: "2026-10-01T15:00:00Z",
        }
      : null,
  });
}

beforeEach(() => {
  useUserStore.setState(useUserStore.getInitialState(), true);
});

describe("useRedactApplicants", () => {
  it.each<[UserRole | null, boolean]>([
    ["admin", true],
    ["hacker", true],
    [null, true],
    ["super_admin", false],
    ["sponsor", false],
  ])("role %s redacts: %s", (role, expected) => {
    setRole(role);
    const { result } = renderHook(() => useRedactApplicants());
    expect(result.current).toBe(expected);
  });
});
