import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useDemoConfig: vi.fn(),
  demoLogin: vi.fn(),
  useSessionContext: vi.fn(),
  errorAlert: vi.fn(),
}));

vi.mock("@/shared/demo", () => ({
  DEMO_HOME: { hacker: "/app", super_admin: "/admin" },
  demoLogin: mocks.demoLogin,
  useDemoConfig: mocks.useDemoConfig,
}));
vi.mock("supertokens-auth-react/recipe/session", () => ({
  useSessionContext: mocks.useSessionContext,
}));
vi.mock("@/shared/lib/api", () => ({ errorAlert: mocks.errorAlert }));

import { DemoBanner } from "./DemoBanner";

const signedIn = (role: string) => ({
  loading: false,
  doesSessionExist: true,
  accessTokenPayload: { role },
});

describe("DemoBanner", () => {
  const assign = vi.fn();

  beforeEach(() => {
    assign.mockReset();
    vi.stubGlobal("location", { ...window.location, assign });
    mocks.useSessionContext.mockReturnValue({
      loading: false,
      doesSessionExist: false,
    });
  });

  it("renders nothing outside the demo", () => {
    mocks.useDemoConfig.mockReturnValue({ enabled: false, reset_hours: 0 });
    const { container } = render(<DemoBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing until the demo setting is known", () => {
    mocks.useDemoConfig.mockReturnValue(null);
    const { container } = render(<DemoBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("warns that data resets, with no switch when signed out", () => {
    mocks.useDemoConfig.mockReturnValue({ enabled: true, reset_hours: 24 });
    render(<DemoBanner />);
    expect(screen.getByLabelText("Demo notice")).toHaveTextContent(
      "Data resets every day and no email is sent.",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("switches a hacker to super admin", async () => {
    mocks.useDemoConfig.mockReturnValue({ enabled: true, reset_hours: 6 });
    mocks.useSessionContext.mockReturnValue(signedIn("hacker"));
    mocks.demoLogin.mockResolvedValue({ status: 200 });
    render(<DemoBanner />);

    expect(screen.getByLabelText("Demo notice")).toHaveTextContent(
      "every 6 hours",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to super admin" }),
    );

    expect(mocks.demoLogin).toHaveBeenCalledWith("super_admin");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/admin"));
  });

  it("switches a super admin to hacker", async () => {
    mocks.useDemoConfig.mockReturnValue({ enabled: true, reset_hours: 24 });
    mocks.useSessionContext.mockReturnValue(signedIn("super_admin"));
    mocks.demoLogin.mockResolvedValue({ status: 200 });
    render(<DemoBanner />);

    await userEvent.click(
      screen.getByRole("button", { name: "Switch to hacker" }),
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/app"));
  });

  it("stays put and reports a failed switch", async () => {
    mocks.useDemoConfig.mockReturnValue({ enabled: true, reset_hours: 24 });
    mocks.useSessionContext.mockReturnValue(signedIn("hacker"));
    const failure = { status: 503, error: "the demo is resetting" };
    mocks.demoLogin.mockResolvedValue(failure);
    render(<DemoBanner />);

    await userEvent.click(
      screen.getByRole("button", { name: "Switch to super admin" }),
    );

    await waitFor(() => expect(mocks.errorAlert).toHaveBeenCalledWith(failure));
    expect(assign).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Switch to super admin" }),
    ).toBeEnabled();
  });
});
