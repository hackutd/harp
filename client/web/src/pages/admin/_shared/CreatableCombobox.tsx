import { IconCheck, IconPlus, IconSelector } from "@tabler/icons-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/shared/lib/utils";

interface CreatableComboboxProps {
  id?: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  /** Shown on the button while nothing is picked, e.g. "Select tier". */
  placeholder: string;
  /** Shown in the search box, e.g. "Search or add a tier". */
  searchPlaceholder: string;
  maxLength?: number;
}

/** Pick an option, or type one that doesn't exist yet to create it. */
export function CreatableCombobox({
  id,
  value,
  options,
  onChange,
  placeholder,
  searchPlaceholder,
  maxLength,
}: CreatableComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const isNew =
    typed !== "" &&
    !options.some((o) => o.toLowerCase() === typed.toLowerCase());

  const pick = (option: string) => {
    onChange(option);
    setOpen(false);
    setQuery("");
  };

  return (
    // modal: the list must scroll while it sits inside a dialog.
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full cursor-pointer justify-between font-normal"
        >
          {value || placeholder}
          <IconSelector className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) p-0"
      >
        <Command>
          <CommandInput
            placeholder={searchPlaceholder}
            value={query}
            onValueChange={setQuery}
            maxLength={maxLength}
          />
          <CommandList>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option}
                  value={option}
                  onSelect={() => pick(option)}
                >
                  <IconCheck
                    className={cn(
                      "size-4",
                      option === value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  {option}
                </CommandItem>
              ))}
              {isNew && (
                <CommandItem
                  value={`create ${typed}`}
                  onSelect={() => pick(typed)}
                >
                  <IconPlus className="size-4" />
                  Create &quot;{typed}&quot;
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
