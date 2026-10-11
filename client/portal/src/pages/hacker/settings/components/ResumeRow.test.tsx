import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Application } from "@/types";

import { ResumeRow } from "./ResumeRow";

vi.mock("@/shared/lib/api", () => ({
  getRequest: vi.fn(),
  patchRequest: vi.fn(),
  postRequest: vi.fn(),
  deleteRequest: vi.fn(),
  errorAlert: vi.fn(),
}));

function application(overrides: Partial<Application> = {}): Application {
  return {
    id: "app-1",
    status: "submitted",
    resume_path: "resumes/user-1/cv.pdf",
    responses: {},
    ...overrides,
  } as Application;
}

function renderRow(app: Application | null, loading = false) {
  return render(
    <ResumeRow
      application={app}
      loading={loading}
      onApplicationChange={vi.fn()}
    />,
  );
}

describe("ResumeRow", () => {
  it("shows a submitted resume as viewable but locked", () => {
    renderRow(application());
    expect(
      screen.getByRole("button", { name: "View resume" }),
    ).toBeInTheDocument();
    expect(screen.getByText("On file · Locked")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete resume" }),
    ).not.toBeInTheDocument();
  });

  it("offers an upload while the application is a draft without a resume", () => {
    renderRow(application({ status: "draft", resume_path: undefined }));
    expect(
      screen.getByRole("button", { name: "Upload resume" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Not uploaded")).toBeInTheDocument();
  });

  it("holds its actions while loading", () => {
    renderRow(null, true);
    expect(screen.getByText("Checking…")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
