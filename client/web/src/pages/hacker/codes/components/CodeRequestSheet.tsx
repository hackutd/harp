import { useEffect, useMemo } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/shared/hooks";
import {
  collectIncompleteSections,
  scrollToFirstInvalidField,
  summarizeIncomplete,
} from "@/shared/lib/form-errors";
import {
  buildDefaultValues,
  buildSchemaResolver,
  deriveSections,
  groupFieldsBySection,
} from "@/shared/lib/schema-utils";

import { SchemaStepRenderer } from "../../apply/steps/SchemaStepRenderer";
import { TeamSummary } from "../../team/components/TeamSummary";
import type { CodePool } from "../api";
import { useCodesStore } from "../store";

interface CodeRequestSheetProps {
  pool: CodePool | null;
  onClose: () => void;
}

/** The form a sponsor's code needs before organizers hand one out. */
export function CodeRequestSheet({ pool, onClose }: CodeRequestSheetProps) {
  const isMobile = useIsMobile();
  const busyId = useCodesStore((s) => s.busyId);
  const request = useCodesStore((s) => s.request);
  const preview = useCodesStore((s) => s.preview);
  const schema = useMemo(() => pool?.schema ?? [], [pool]);

  const sections = useMemo(() => deriveSections(schema), [schema]);
  const grouped = useMemo(() => groupFieldsBySection(schema), [schema]);
  const resolver = useMemo(() => buildSchemaResolver(schema), [schema]);
  const form = useForm({
    resolver,
    defaultValues: buildDefaultValues(schema),
    mode: "onTouched",
  });

  useEffect(() => {
    form.reset(buildDefaultValues(schema));
  }, [form, schema]);

  const submit = form.handleSubmit(
    async (values) => {
      if (!pool || preview) return;
      const fieldIds = new Set(schema.map((f) => f.id));
      const responses = Object.fromEntries(
        Object.entries(values).filter(([key]) => fieldIds.has(key)),
      );
      if (await request(pool.sponsor_id, responses)) {
        toast.success("Request sent. We'll let you know when it's decided.");
        onClose();
      }
    },
    (errors) => {
      toast.error(
        summarizeIncomplete(collectIncompleteSections(schema, errors)),
      );
      scrollToFirstInvalidField();
    },
  );

  return (
    <Sheet open={pool !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={
          isMobile
            ? "max-h-[90svh] overflow-y-auto rounded-t-xl p-5 pb-8"
            : "w-full overflow-y-auto p-6 sm:max-w-lg"
        }
      >
        <SheetTitle className="text-xl font-light tracking-tight">
          Request a {pool?.sponsor_name} code
        </SheetTitle>
        <SheetDescription className="text-sm font-light text-ink/65">
          {pool?.per_team ? (
            <>
              <strong className="font-bold text-black theme-dark:text-white">
                Only one code is available per team
              </strong>
              . Make sure your entire team has joined before sending this
              request. The organizers review each request.
            </>
          ) : (
            "The organizers review each request."
          )}
        </SheetDescription>

        <FormProvider {...form}>
          <form onSubmit={submit} className="mt-6 space-y-8">
            {pool?.per_team && <TeamSummary />}
            {sections.map((section) => (
              <SchemaStepRenderer
                key={section.id}
                sectionLabel={section.label}
                fields={grouped[section.id] ?? []}
                headingClassName="text-lg"
                dense
              />
            ))}
            <Button
              type="submit"
              disabled={preview}
              loading={busyId === pool?.sponsor_id}
              className="h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
            >
              Send request
            </Button>
          </form>
        </FormProvider>
      </SheetContent>
    </Sheet>
  );
}
