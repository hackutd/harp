import { useEffect, useMemo, useState } from "react";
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
import { errorAlert } from "@/shared/lib/api";
import {
  collectIncompleteSections,
  scrollToFirstInvalidField,
  summarizeIncomplete,
} from "@/shared/lib/form-errors";
import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";
import {
  buildDefaultValues,
  buildSchemaResolver,
  deriveSections,
  groupFieldsBySection,
} from "@/shared/lib/schema-utils";
import type { ApplicationSchemaField } from "@/types";

import { SchemaStepRenderer } from "../../apply/steps/SchemaStepRenderer";
import { createHardwareRequest } from "../api";
import type { Cart } from "../types";
import { useTeamEmails } from "../useTeamEmails";
import { cartCount, setCartQuantity } from "../utils";
import { QuantityStepper } from "./ItemCard";
import { TeamEmailsField } from "./TeamEmailsField";

interface RequestSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: HardwareItem[];
  cart: Cart;
  onCartChange: (cart: Cart) => void;
  /** Why the team can't send a request right now, if it can't. */
  blockedReason: string | null;
  schema: ApplicationSchemaField[];
  maxTeamSize: number;
  /** Requests a hacker can be on at once, for the one-request nudge. */
  maxOpenRequests: number;
  userEmail: string;
  /** Teammates from the last request or print, offered as a shortcut. */
  suggestedTeam: string[];
  onSubmitted: (request: HardwareRequest) => void;
}

export function RequestSheet({
  open,
  onOpenChange,
  items,
  cart,
  onCartChange,
  blockedReason,
  schema,
  maxTeamSize,
  maxOpenRequests,
  userEmail,
  suggestedTeam,
  onSubmitted,
}: RequestSheetProps) {
  const isMobile = useIsMobile();
  const team = useTeamEmails(userEmail, maxTeamSize);
  const [submitting, setSubmitting] = useState(false);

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

  const chosen = items.filter((item) => cart[item.id]);
  const units = cartCount(cart);
  const submit = form.handleSubmit(
    async (values) => {
      const teammates = team.commit();
      if (!teammates) return;
      const fieldIds = new Set(schema.map((f) => f.id));
      const responses: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(values)) {
        if (fieldIds.has(key)) responses[key] = value;
      }

      setSubmitting(true);
      const res = await createHardwareRequest({
        items: Object.entries(cart).map(([item_id, quantity]) => ({
          item_id,
          quantity,
        })),
        team_emails: teammates,
        responses,
      });
      setSubmitting(false);
      if (res.status === 201 && res.data) {
        toast.success("Request sent. We'll let your team know.");
        team.reset();
        form.reset(buildDefaultValues(schema));
        onSubmitted(res.data.request);
      } else {
        // The server names the reason: closed, not checked in, a teammate
        // without an RSVP, too many open requests.
        errorAlert(res);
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
    <Sheet open={open} onOpenChange={onOpenChange}>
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
          Request hardware
        </SheetTitle>
        <SheetDescription className="text-sm font-light text-ink/65">
          Add everything your team needs before you send. You&apos;re only
          allowed {maxOpenRequests} requests at the same time. Approved requests
          are held for one hour at the hardware desk.
        </SheetDescription>
        {blockedReason && (
          <p className="mt-4 rounded-xl border border-ink/10 p-4 text-sm font-light text-ink/85">
            {blockedReason}
          </p>
        )}

        <FormProvider {...form}>
          <form onSubmit={submit} className="mt-6 space-y-8">
            <section>
              <h3 className="text-sm font-medium text-ink/65">Your picks</h3>
              {chosen.length === 0 ? (
                <p className="mt-3 text-sm font-light text-ink/65">
                  Nothing picked yet.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-ink/10">
                  {chosen.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <span className="min-w-0 text-sm text-ink">
                        {item.name}
                      </span>
                      <QuantityStepper
                        name={item.name}
                        quantity={cart[item.id]}
                        max={item.available}
                        onChange={(q) =>
                          onCartChange(setCartQuantity(cart, item, q))
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <TeamEmailsField
              team={team}
              userEmail={userEmail}
              suggested={suggestedTeam}
              description="Add the email each teammate signed in to Harp with. Everyone listed sees this request and hears when it's decided."
            />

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
              loading={submitting}
              disabled={chosen.length === 0 || !!blockedReason}
              className="h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
            >
              {units === 0
                ? "Send request"
                : `Request ${units} ${units === 1 ? "item" : "items"}`}
            </Button>
          </form>
        </FormProvider>
      </SheetContent>
    </Sheet>
  );
}
