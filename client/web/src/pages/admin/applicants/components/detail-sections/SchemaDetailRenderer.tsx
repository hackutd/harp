import { Label } from "@/components/ui/label";
import { useRedactApplicants } from "@/shared/hooks";
import { safeExternalURL } from "@/shared/lib/external-url";
import { isRedactedField } from "@/shared/lib/redaction";
import {
  deriveSections,
  formatResponseValue,
  getResponseValue,
  groupFieldsBySection,
  isFieldVisible,
} from "@/shared/lib/schema-utils";
import type { Application } from "@/types";

import { CopyResponseButton } from "./CopyResponseButton";

const SHORT_ANSWERS_SECTION = "short_answers";

interface SchemaDetailRendererProps {
  /** Only the schema and answers are read, so sponsor views can reuse it. */
  application: Pick<Application, "application_schema" | "responses">;
  /** Sections to skip (e.g., "links" if rendered separately). */
  skipSections?: string[];
}

export function SchemaDetailRenderer({
  application,
  skipSections = [],
}: SchemaDetailRendererProps) {
  const redact = useRedactApplicants();
  const allFields = application.application_schema ?? [];
  // Admins grade blind: name, contact info, profile links, race, and
  // ethnicity never reach the panel.
  const schema = redact
    ? allFields.filter((f) => !isRedactedField(f))
    : allFields;
  const responses = application.responses ?? {};
  const sections = deriveSections(schema);
  const grouped = groupFieldsBySection(schema);

  return (
    <>
      {sections
        .filter((s) => !skipSections.includes(s.id))
        .map((section) => {
          const fields = grouped[section.id]?.filter((f) =>
            isFieldVisible(f, responses),
          );
          if (!fields || fields.length === 0) return null;

          const isShortAnswers = section.id === SHORT_ANSWERS_SECTION;
          const allAnswers = isShortAnswers
            ? fields
                .map((f) => getResponseValue(responses, f.id, ""))
                .filter((v): v is string => typeof v === "string" && !!v)
                .join("\n\n")
            : "";

          return (
            <div key={section.id}>
              <div className="flex items-center gap-1 mb-2">
                <h4 className="text-sm font-semibold">{section.label}</h4>
                {allAnswers && (
                  <CopyResponseButton text={allAnswers} label={section.label} />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {fields.map((field) => {
                  const value = getResponseValue(responses, field.id, null);
                  // For links section fields (text type with URL-like values), render as links
                  if (
                    section.id === "links" &&
                    field.type === "text" &&
                    typeof value === "string" &&
                    value
                  ) {
                    // Applicants type these, so only http(s) becomes a link.
                    const href = safeExternalURL(value);
                    return (
                      <div key={field.id} className="col-span-full">
                        <Label className="text-muted-foreground text-xs">
                          {field.label}
                        </Label>
                        <p>
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:underline break-all cursor-pointer"
                            >
                              {value}
                            </a>
                          ) : (
                            <span className="break-all">{value}</span>
                          )}
                        </p>
                      </div>
                    );
                  }

                  // Short-answer responses run long, so they get their own
                  // row instead of being squeezed into a grid column.
                  if (field.type === "textarea") {
                    return (
                      <div key={field.id} className="col-span-full">
                        <Label className="text-muted-foreground text-xs">
                          {field.label}
                        </Label>
                        <p
                          className={
                            isShortAnswers
                              ? "whitespace-pre-wrap mt-1 rounded-md border bg-admin-panel px-3 py-2 text-[15px] leading-relaxed"
                              : "whitespace-pre-wrap"
                          }
                        >
                          {formatResponseValue(value, field)}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div key={field.id}>
                      <Label className="text-muted-foreground text-xs">
                        {field.label}
                      </Label>
                      <p>{formatResponseValue(value, field)}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
    </>
  );
}
