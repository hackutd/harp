import { IconX } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { isEmail, parseEmails, setCartQuantity } from "../utils";
import { QuantityStepper } from "./ItemCard";

interface RequestSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: HardwareItem[];
  cart: Cart;
  onCartChange: (cart: Cart) => void;
  schema: ApplicationSchemaField[];
  maxTeamSize: number;
  userEmail: string;
  onSubmitted: (request: HardwareRequest) => void;
}

export function RequestSheet({
  open,
  onOpenChange,
  items,
  cart,
  onCartChange,
  schema,
  maxTeamSize,
  userEmail,
  onSubmitted,
}: RequestSheetProps) {
  const isMobile = useIsMobile();
  const [teammates, setTeammates] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [emailError, setEmailError] = useState("");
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
  const roomLeft = maxTeamSize - 1 - teammates.length;

  // Adds whatever is typed or pasted, keeping anything invalid in the box so
  // it can be fixed rather than retyped.
  const commitDraft = (): string[] => {
    const parsed = parseEmails(draft).filter(
      (e) => e !== userEmail.toLowerCase() && !teammates.includes(e),
    );
    const invalid = parsed.filter((e) => !isEmail(e));
    const valid = parsed.filter(isEmail).slice(0, Math.max(roomLeft, 0));
    const next = [...teammates, ...valid];
    setTeammates(next);
    setDraft(invalid.join(" "));
    setEmailError(
      invalid.length > 0
        ? `${invalid.join(", ")} isn't an email address`
        : parsed.filter(isEmail).length > valid.length
          ? `A team has at most ${maxTeamSize} people`
          : "",
    );
    return next;
  };

  const submit = form.handleSubmit(
    async (values) => {
      const team = commitDraft();
      if (draft.trim() && parseEmails(draft).some((e) => !isEmail(e))) return;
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
        team_emails: team,
        responses,
      });
      setSubmitting(false);
      if (res.status === 201 && res.data) {
        toast.success("Request sent. We'll let your team know.");
        setTeammates([]);
        form.reset(buildDefaultValues(schema));
        onSubmitted(res.data.request);
      } else if (res.status === 403) {
        errorAlert(
          res,
          "Hardware requests are closed, or you haven't checked in yet.",
        );
      } else {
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
          Approved requests are held for one hour at the hardware desk.
        </SheetDescription>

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

            <section>
              <h3 className="text-sm font-medium text-ink/65">Your team</h3>
              <p className="mt-1 text-xs font-light text-ink/55">
                Add the email each teammate signed in to Harp with. Everyone
                listed sees this request and hears when it&apos;s decided.
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                <li className="rounded-full bg-ink/5 px-3 py-1.5 text-sm font-light text-ink">
                  {userEmail} (you)
                </li>
                {teammates.map((email) => (
                  <li
                    key={email}
                    className="flex items-center gap-1 rounded-full border border-ink/15 py-1 pr-1 pl-3 text-sm font-light text-ink"
                  >
                    {email}
                    <button
                      type="button"
                      onClick={() =>
                        setTeammates(teammates.filter((t) => t !== email))
                      }
                      aria-label={`Remove ${email}`}
                      className="flex size-7 items-center justify-center rounded-full text-ink/65 hover:bg-surface-2 hover:text-ink"
                    >
                      <IconX className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              {roomLeft > 0 && (
                <Input
                  type="email"
                  inputMode="email"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setEmailError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      commitDraft();
                    }
                  }}
                  onBlur={() => draft.trim() && commitDraft()}
                  placeholder="teammate@example.com"
                  aria-label="Teammate email"
                  aria-invalid={!!emailError}
                  className="mt-3 h-11"
                />
              )}
              {emailError && (
                <p className="mt-2 text-xs text-red-400">{emailError}</p>
              )}
            </section>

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
              disabled={chosen.length === 0}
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
