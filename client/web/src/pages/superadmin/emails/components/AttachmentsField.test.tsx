import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { EmailAttachment } from "../types";
import { AttachmentsField } from "./AttachmentsField";

const emailsApi = vi.hoisted(() => ({ uploadEmailAttachment: vi.fn() }));
vi.mock("../api", () => emailsApi);

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const pdf = (id: string): EmailAttachment => ({ id, filename: `${id}.pdf` });

describe("AttachmentsField", () => {
  it("adds an uploaded PDF", async () => {
    emailsApi.uploadEmailAttachment.mockResolvedValue({ attachment: pdf("b") });
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<AttachmentsField attachments={[pdf("a")]} onChange={onChange} />);

    await user.upload(
      screen.getByLabelText("PDF to attach"),
      new File(["%PDF"], "b.pdf", { type: "application/pdf" }),
    );

    expect(onChange).toHaveBeenCalledWith([pdf("a"), pdf("b")]);
  });

  it("shows why an upload failed and changes nothing", async () => {
    emailsApi.uploadEmailAttachment.mockResolvedValue({
      error: "Attachments can be at most 5 MB.",
    });
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<AttachmentsField attachments={[]} onChange={onChange} />);

    await user.upload(
      screen.getByLabelText("PDF to attach"),
      new File(["%PDF"], "big.pdf", { type: "application/pdf" }),
    );

    expect(toast.error).toHaveBeenCalledWith(
      "Attachments can be at most 5 MB.",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes one and stops at the limit", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <AttachmentsField
        attachments={[pdf("a"), pdf("b"), pdf("c")]}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("button", { name: /attach pdf/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove b.pdf" }));
    expect(onChange).toHaveBeenCalledWith([pdf("a"), pdf("c")]);
  });
});
