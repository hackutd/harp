import { IconPlus } from "@tabler/icons-react";
import { memo } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/lib/utils";

import type { EmailTemplateSummary } from "../types";
import { groupTemplates, KIND_LABELS } from "../utils";

interface TemplateListProps {
  templates: EmailTemplateSummary[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onCreate: () => void;
}

export const TemplateList = memo(function TemplateList({
  templates,
  selectedKey,
  onSelect,
  onCreate,
}: TemplateListProps) {
  return (
    <nav aria-label="Emails" className="flex flex-col gap-5">
      {groupTemplates(templates).map(({ kind, templates: group }) => (
        <section key={kind} className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-xs font-medium text-muted-foreground">
              {KIND_LABELS[kind]}
            </h2>
            {kind === "campaign" && (
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label="New email"
                onClick={onCreate}
              >
                <IconPlus className="size-3.5" />
              </Button>
            )}
          </div>
          {group.length === 0 && kind === "campaign" && (
            <p className="px-2 text-xs text-muted-foreground">
              Write your own email to send to anyone.
            </p>
          )}
          {group.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onSelect(t.key)}
              aria-current={t.key === selectedKey ? "true" : undefined}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                t.key === selectedKey && "bg-muted font-medium",
              )}
            >
              <span className="truncate">{t.name}</span>
              {t.customized && kind !== "campaign" && (
                <Badge variant="secondary" className="shrink-0">
                  Edited
                </Badge>
              )}
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
});
