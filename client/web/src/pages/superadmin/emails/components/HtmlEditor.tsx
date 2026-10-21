import { html } from "@codemirror/lang-html";
import { IconBraces, IconPhotoUp } from "@tabler/icons-react";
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
import { useTheme } from "@/shared/hooks";

import { EMAIL_IMAGE_TYPES, uploadEmailImage } from "../api";
import { LAYOUT_SNIPPETS, type TemplateSnippet, variablesFor } from "../utils";

const EXTENSIONS = [html(), EditorView.lineWrapping];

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
    <div className="flex min-h-0 flex-col gap-2">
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
