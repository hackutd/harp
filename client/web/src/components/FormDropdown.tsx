import { IconCheck, IconChevronDown } from "@tabler/icons-react";
import { type ComponentProps, type ReactNode, useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/shared/lib/utils";

// Soft charcoal dropdown panel. It is lighter than the portal surface for
// visibility while remaining part of the dark theme. It slides down out of the
// field it belongs to.
export const formDropdownContent =
  "origin-top overflow-hidden rounded-lg border border-ink/15 !bg-surface-2 p-0 !text-ink ease-[cubic-bezier(0.16,1,0.3,1)] data-[state=open]:duration-[400ms] data-[state=closed]:duration-200 data-[state=open]:!zoom-in-100 data-[state=closed]:!zoom-out-100 data-[side=bottom]:!slide-in-from-top-3 data-[side=top]:!slide-in-from-bottom-3";

export const formDropdownItem =
  "flex w-full cursor-pointer items-center justify-between gap-2 border-b border-ink/10 px-5 py-3.5 text-left text-sm font-light text-ink/85 transition-colors last:border-b-0 hover:bg-ink/5 hover:text-ink focus-visible:bg-ink/5 focus-visible:text-ink focus-visible:outline-none";

// The application form's underlined field, which the trigger matches.
export const underlineField =
  "h-11 rounded-none border-0 border-b border-ink/10 bg-transparent px-0 pt-3.5 pb-1 text-base font-light shadow-none transition-colors focus-visible:border-ice/50 focus-visible:ring-0 dark:bg-transparent";

export interface FormDropdownOption {
  value: string;
  label: ReactNode;
}

type FormDropdownProps = {
  value: string;
  options: FormDropdownOption[];
  onChange: (value: string) => void;
  placeholder: string;
} & Omit<ComponentProps<typeof PopoverTrigger>, "onChange" | "value">;

/**
 * The hacker-side single-choice dropdown: an underlined field that opens a
 * charcoal list. Extra props (id, aria-*, onBlur) go to the trigger, so it
 * works inside a FormControl.
 */
export function FormDropdown({
  value,
  options,
  onChange,
  placeholder,
  className,
  ...triggerProps
}: FormDropdownProps) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...triggerProps}
        className={cn(
          underlineField,
          "flex w-full items-center justify-between gap-2 outline-none",
          !selected && "text-ink/65",
          className,
        )}
      >
        <span className={cn("min-w-0 truncate", !selected && "text-sm")}>
          {selected ? selected.label : placeholder}
        </span>
        <IconChevronDown
          className={cn(
            "size-4 shrink-0 opacity-50 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
            open && "rotate-180",
          )}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={-6}
        data-hacker-form-dropdown
        className={cn(
          formDropdownContent,
          "w-[var(--radix-popover-trigger-width)]",
        )}
      >
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={formDropdownItem}
            onClick={() => {
              onChange(opt.value);
              setOpen(false);
            }}
          >
            <span className="min-w-0 truncate">{opt.label}</span>
            {opt.value === value && <IconCheck className="size-4 shrink-0" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
