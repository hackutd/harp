import { IconFileTypePdf, IconPaperclip, IconX } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { uploadEmailAttachment } from "../api";
import type { EmailAttachment } from "../types";

// Matches the backend's limit, which keeps a send under mail size limits.
export const MAX_EMAIL_ATTACHMENTS = 3;

interface AttachmentsFieldProps {
  attachments: EmailAttachment[];
  onChange: (attachments: EmailAttachment[]) => void;
}

export function AttachmentsField({
  attachments,
  onChange,
}: AttachmentsFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const { attachment, error } = await uploadEmailAttachment(file);
    setUploading(false);
    if (!attachment) {
      toast.error(error ?? "Couldn't upload the file");
      return;
    }
    onChange([...attachments, attachment]);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        className="hidden"
        aria-label="PDF to attach"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {attachments.map((a) => (
        <Badge key={a.id} variant="secondary" className="gap-1 pr-1">
          <IconFileTypePdf className="size-3.5" />
          {a.filename}
          <button
            type="button"
            aria-label={`Remove ${a.filename}`}
            className="cursor-pointer rounded-sm p-0.5 hover:bg-muted-foreground/20"
            onClick={() => onChange(attachments.filter((x) => x.id !== a.id))}
          >
            <IconX className="size-3" />
          </button>
        </Badge>
      ))}
      <Tooltip>
        {/* The span keeps the hint showing once the limit disables the button. */}
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={uploading ? "Uploading PDF" : "Attach PDF"}
              loading={uploading}
              disabled={attachments.length >= MAX_EMAIL_ATTACHMENTS}
              onClick={() => input.current?.click()}
            >
              {!uploading && <IconPaperclip className="size-4" />}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          Up to {MAX_EMAIL_ATTACHMENTS} PDFs of 5 MB each, sent to every
          recipient.
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
