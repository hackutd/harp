import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useUserStore } from "@/shared/stores";

import RequireAuth from "./RequireAuth";

vi.mock("supertokens-auth-react/recipe/session", () => ({
  useSessionContext: () => ({ loading: false, doesSessionExist: true }),
}));

const api = vi.hoisted(() => ({ getRequest: vi.fn() }));
vi.mock("@/shared/lib/api", () => api);

function renderGuard() {
  const router = createMemoryRouter([
    {
      path: "/",
      element: <RequireAuth>portal</RequireAuth>,
      errorElement: <p>error page</p>,
    },
  ]);
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  useUserStore.setState(useUserStore.getInitialState(), true);
});

describe("RequireAuth", () => {
  it("shows the error page instead of loading forever when /auth/me fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.getRequest.mockResolvedValue({ status: 500, error: "boom" });

    renderGuard();

    expect(await screen.findByText("error page")).toBeInTheDocument();
    // Cleared on unmount, so the next visit fetches again.
    expect(useUserStore.getState().authError).toBeNull();
  });
});
