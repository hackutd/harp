import {
  IconBolt,
  IconGavel,
  IconPencil,
  IconPlus,
  type TablerIcon,
} from "@tabler/icons-react";
import { memo } from "react";

import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import type { EmailTemplateKind, EmailTemplateSummary } from "../types";
import { groupTemplates, KIND_LABELS } from "../utils";

const KIND_ICONS: Record<EmailTemplateKind, TablerIcon> = {
  decision: IconGavel,
  automatic: IconBolt,
  campaign: IconPencil,
};

interface TemplateListProps {
  templates: EmailTemplateSummary[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onCreate: () => void;
}

/** Built from the portal sidebar's parts so it matches its look in a sidebar tone class. */
export const TemplateList = memo(function TemplateList({
  templates,
  selectedKey,
  onSelect,
  onCreate,
}: TemplateListProps) {
  return (
    <nav aria-label="Emails">
      {groupTemplates(templates).map(({ kind, templates: group }) => {
        const Icon = KIND_ICONS[kind];
        return (
          <SidebarGroup key={kind}>
            <SidebarGroupLabel className="gap-2">
              <Icon strokeWidth={1.5} />
              {KIND_LABELS[kind]}
            </SidebarGroupLabel>
            {kind === "campaign" && (
              <SidebarGroupAction aria-label="New email" onClick={onCreate}>
                <IconPlus />
              </SidebarGroupAction>
            )}
            {group.length === 0 && kind === "campaign" && (
              <p className="px-2 text-xs text-sidebar-foreground/70">
                Write your own email to send to anyone.
              </p>
            )}
            <SidebarMenu>
              {group.map((t) => (
                <SidebarMenuItem key={t.key}>
                  <SidebarMenuButton
                    isActive={t.key === selectedKey}
                    className={
                      t.customized && kind !== "campaign" ? "pr-14" : undefined
                    }
                    aria-current={t.key === selectedKey ? "true" : undefined}
                    onClick={() => onSelect(t.key)}
                  >
                    <span>{t.name}</span>
                  </SidebarMenuButton>
                  {t.customized && kind !== "campaign" && (
                    <SidebarMenuBadge className="font-light">
                      Edited
                    </SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        );
      })}
    </nav>
  );
});
