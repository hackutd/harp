import { html } from "@codemirror/lang-html";
import { IconBraces } from "@tabler/icons-react";
import CodeMirror, {
  EditorView,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import { useRef } from "react";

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

  const insert = (text: string) => {
    const view = editor.current?.view;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  };

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">HTML</p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <IconBraces className="size-4" />
              Insert
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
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
