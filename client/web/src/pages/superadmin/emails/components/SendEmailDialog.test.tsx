import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailAudience, EmailAudienceResponse } from "../types";
import { SendEmailDialog } from "./SendEmailDialog";

const emailsApi = vi.hoisted(() => ({
  previewAudience: vi.fn(),
  sendEmail: vi.fn(),
  audienceExportUrl: vi.fn(),
}));
vi.mock("../api", () => emailsApi);

const scansApi = vi.hoisted(() => ({ fetchScanTypes: vi.fn() }));
vi.mock("@/shared/scans/api", () => scansApi);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function summary(
  overrides: Partial<EmailAudienceResponse> = {},
): EmailAudienceResponse {
  return {
    total: 3,
    already_sent: 1,
    without_account: 0,
    sample: [
      {
        email: "ada@example.com",
        user_id: "u1",
        first_name: "Ada",
        already_sent: false,
      },
    ],
    ...overrides,
  };
}

function renderDialog(
  props: Partial<Parameters<typeof SendEmailDialog>[0]> = {},
) {
  const onOpenChange = vi.fn();
  render(
    <SendEmailDialog
      open
      onOpenChange={onOpenChange}
      templateKey="c1"
      templateName="RSVP reminder"
      hasUnsavedEdits={false}
      {...props}
    />,
  );
  return { onOpenChange };
}

beforeEach(() => {
  scansApi.fetchScanTypes.mockResolvedValue({
    status: 200,
    data: { scan_types: [] },
  });
  emailsApi.previewAudience.mockResolvedValue({
    status: 200,
    data: summary(),
  });
});

describe("SendEmailDialog", () => {
  it("leaves out people already sent it, then sends the filters chosen", async () => {
    emailsApi.sendEmail.mockResolvedValue({
      status: 202,
      data: { send_id: "s1", queued: 2, skipped: 1, push_recipients: 0 },
    });
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    expect(await screen.findByText(/1 already sent this/)).toBeInTheDocument();
    await user.click(screen.getByLabelText("Hackers"));
    await user.click(await screen.findByRole("button", { name: /send to 2/i }));
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(emailsApi.sendEmail).toHaveBeenCalledWith({
      template_key: "c1",
      audience: { mode: "filter", roles: ["hacker"] } satisfies EmailAudience,
      skip_already_sent: true,
      send_push: false,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("counts everyone once skipping is off", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText(/1 already sent this/);
    await user.click(
      screen.getByLabelText("Skip people already sent this email"),
    );

    expect(screen.getByRole("button", { name: /send to 3/i })).toBeEnabled();
  });

  it("won't send while there are unsaved edits", async () => {
    renderDialog({ hasUnsavedEdits: true });

    await screen.findByText(/1 already sent this/);
    expect(screen.getByText(/unsaved edits/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send to 2/i })).toBeDisabled();
  });

  it("won't send QR codes to addresses without an account", async () => {
    emailsApi.previewAudience.mockResolvedValue({
      status: 200,
      data: summary({ without_account: 1 }),
    });
    renderDialog({ templateKey: "qr_email", templateName: "QR" });

    expect(
      await screen.findByText(/QR codes can only go to people with an account/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send to 2/i })).toBeDisabled();
  });

  it("asks for an address before counting a pasted list", async () => {
    const user = userEvent.setup();
    renderDialog();
    await screen.findByText(/1 already sent this/);

    await user.click(screen.getByRole("tab", { name: "Pasted list" }));

    expect(screen.getByText("Paste at least one address.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /export csv/i })).toBeNull();
  });
});
