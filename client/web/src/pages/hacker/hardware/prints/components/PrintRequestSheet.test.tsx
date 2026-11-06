import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makePrintJob } from "@/shared/lib/prints.fixtures";

import { replyPrintJob } from "../api";
import type { PrintsPageData } from "../types";
import { PrintRequestSheet } from "./PrintRequestSheet";

vi.mock("../api", () => ({
  createPrintJob: vi.fn(),
  replacePrintFile: vi.fn(),
  replyPrintJob: vi.fn(),
  uploadStl: vi.fn(),
}));
vi.mock("../../../team/components/TeamSummary", () => ({
  TeamSummary: () => null,
}));

const page: PrintsPageData = {
  jobs: [],
  schema: [],
  requests_open: true,
  checked_in: true,
  max_active_jobs: 2,
  max_copies: 4,
  max_file_bytes: 50 << 20,
  bed: { x: 256, y: 256, z: 256 },
  printers: [],
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe("PrintRequestSheet fixing a print", () => {
  it("sends a reply alone, keeping the file", async () => {
    const fixing = makePrintJob({
      status: "changes_requested",
      staff_message: "Too thin",
    });
    const replied = { ...fixing, status: "pending" as const };
    vi.mocked(replyPrintJob).mockResolvedValue({
      status: 200,
      data: { job: replied },
    });
    const onSaved = vi.fn();
    render(
      <PrintRequestSheet
        open
        onOpenChange={vi.fn()}
        page={page}
        fixing={fixing}
        onSaved={onSaved}
      />,
    );

    const send = screen.getByRole("button", { name: "Send reply" });
    expect(send).toBeDisabled();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Reply to the print desk" }),
      "  The walls are 2 mm, print it as is ",
    );
    await userEvent.click(send);

    expect(replyPrintJob).toHaveBeenCalledWith(
      "job-1",
      "The walls are 2 mm, print it as is",
    );
    expect(onSaved).toHaveBeenCalledWith(replied);
  });
});

describe("PrintRequestSheet sending a new print", () => {
  const renderSheet = (overrides: Partial<PrintsPageData>) =>
    render(
      <PrintRequestSheet
        open
        onOpenChange={vi.fn()}
        page={{ ...page, ...overrides }}
        fixing={null}
        onSaved={vi.fn()}
      />,
    );

  it("locks the form while the team can't send", () => {
    renderSheet({ requests_open: false });

    expect(
      screen.getByText("3D prints open during hacking."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Choose or drop an STL/)).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "One more copy" }),
    ).toBeDisabled();
  });

  it("leaves the form open when the team can send", () => {
    renderSheet({});

    expect(screen.getByLabelText(/Choose or drop an STL/)).toBeEnabled();
  });
});
