import { html } from "@codemirror/lang-html";
import {
  IconBraces,
  IconCopy,
  IconPhotoUp,
  IconSparkles,
} from "@tabler/icons-react";
import CodeMirror, {
  EditorView,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTheme } from "@/shared/hooks";

import { EMAIL_IMAGE_TYPES, uploadEmailImage } from "../api";
import {
  aiPromptFor,
  LAYOUT_SNIPPETS,
  type TemplateSnippet,
  variablesFor,
} from "../utils";

const EXTENSIONS = [html(), EditorView.lineWrapping];

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Couldn't copy to the clipboard");
  }
}

interface HtmlEditorProps {
  templateKey: string;
  value: string;
  onChange: (value: string) => void;
}

export function HtmlEditor({ templateKey, value, onChange }: HtmlEditorProps) {
  const theme = useTheme();
  const editor = useRef<ReactCodeMirrorRef>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const insert = (text: string) => {
    const view = editor.current?.view;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  };

  const handleImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const { url, error } = await uploadEmailImage(file);
    setUploading(false);
    if (!url) {
      toast.error(error ?? "Couldn't upload the image");
      return;
    }
    insert(
      `<img src="${url}" alt="" style="display: block; max-width: 100%; height: auto; border: 0" />`,
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <input
        ref={imageInput}
        type="file"
        accept={EMAIL_IMAGE_TYPES.join(",")}
        className="hidden"
        aria-label="Image to upload"
        onChange={(e) => {
          handleImage(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">HTML</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Copy HTML"
                onClick={() => copy(value, "HTML copied")}
              >
                <IconCopy className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy HTML</TooltipContent>
          </Tooltip>
          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="AI prompt"
                  >
                    <IconSparkles className="size-4" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>AI prompt</TooltipContent>
            </Tooltip>
            <PopoverContent align="end" className="w-80 text-sm">
              <p className="font-medium">Write this email with AI</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  Copy the prompt. It holds this email's HTML and the rules for
                  it.
                </li>
                <li>
                  Paste it into ChatGPT, Claude or another AI, and finish the
                  last line with the email you want, such as "An RSVP reminder:
                  RSVPs close November 1."
                </li>
                <li>
                  Replace the HTML here with the code it replies with, and put
                  its first line in Subject.
                </li>
                <li>Check the preview, send a test to yourself, then save.</li>
              </ol>
              <Button
                size="sm"
                className="mt-3 w-full"
                onClick={() =>
                  copy(aiPromptFor(templateKey, value), "Prompt copied")
                }
              >
                <IconCopy className="size-4" />
                Copy prompt
              </Button>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" loading={uploading}>
                {!uploading && <IconBraces className="size-4" />}
                {uploading ? "Uploading…" : "Insert"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem onSelect={() => imageInput.current?.click()}>
                <IconPhotoUp className="size-4" />
                Upload image…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <SnippetItems
                label="Variables"
                snippets={variablesFor(templateKey)}
                onInsert={insert}
              />
              <DropdownMenuSeparator />
              <SnippetItems
                label="Layout blocks"
                snippets={LAYOUT_SNIPPETS}
                onInsert={insert}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
        <CodeMirror
          ref={editor}
          value={value}
          onChange={onChange}
          extensions={EXTENSIONS}
          theme={theme === "dark" ? "dark" : "light"}
          height="100%"
          className="h-full text-xs"
          aria-label="Email HTML"
        />
      </div>
    </div>
  );
}

interface SnippetItemsProps {
  label: string;
  snippets: TemplateSnippet[];
  onInsert: (text: string) => void;
}

function SnippetItems({ label, snippets, onInsert }: SnippetItemsProps) {
  return (
    <>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {snippets.map((s) => (
        <DropdownMenuItem
          key={s.label}
          onSelect={() => onInsert(s.text)}
          className="flex flex-col items-start gap-0"
        >
          <span>{s.label}</span>
          <span className="text-xs text-muted-foreground">{s.description}</span>
        </DropdownMenuItem>
      ))}
    </>
  );
}
