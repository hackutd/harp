import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconPencil,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { onsiteWarning } from "../tiers";

interface TierOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Every tier, in the current order (see tierOptions). */
  tiers: string[];
  /** Tiers some sponsor is in; those can't be removed. */
  usedTiers: Set<string>;
  saving: boolean;
  onSave: (tiers: string[]) => Promise<boolean>;
  onRename: (from: string, to: string) => Promise<boolean>;
}

/** The amber note for a change that adds or takes away on-site interviews. */
export function OnsiteWarning({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    >
      <IconAlertTriangle aria-hidden className="mt-px size-3.5 shrink-0" />
      {message}
    </p>
  );
}

function RenameRow({
  tier,
  tiers,
  saving,
  onRename,
  onDone,
}: {
  tier: string;
  tiers: string[];
  saving: boolean;
  onRename: (to: string) => Promise<void>;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(tier);
  const name = draft.trim();
  const taken = tiers.some(
    (t) => t !== tier && t.toLowerCase() === name.toLowerCase(),
  );
  const canSubmit = name !== "" && name !== tier && !taken;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSubmit) onRename(name);
  };

  return (
    <form onSubmit={submit} className="flex-1 space-y-2">
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          value={draft}
          maxLength={50}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Escape would otherwise close the whole dialog.
            if (e.key === "Escape") {
              e.stopPropagation();
              onDone();
            }
          }}
          aria-label={`New name for ${tier}`}
          aria-invalid={taken || undefined}
          className="h-8"
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon-sm"
          disabled={!canSubmit}
          loading={saving}
          aria-label="Save name"
          className="cursor-pointer"
        >
          <IconCheck className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onDone}
          aria-label="Cancel rename"
          className="cursor-pointer"
        >
          <IconX className="size-4" />
        </Button>
      </div>
      {taken ? (
        <p className="text-xs text-destructive">
          A tier with that name already exists.
        </p>
      ) : (
        name && <OnsiteWarning message={onsiteWarning(tier, name)} />
      )}
    </form>
  );
}

function TierOrderList({
  tiers: initial,
  usedTiers,
  saving,
  onSave,
  onRename,
  onCancel,
}: Omit<TierOrderDialogProps, "open" | "onOpenChange"> & {
  onCancel: () => void;
}) {
  const [tiers, setTiers] = useState(initial);
  const [renaming, setRenaming] = useState<string | null>(null);

  const move = (from: number, to: number) => {
    const next = [...tiers];
    [next[from], next[to]] = [next[to], next[from]];
    setTiers(next);
  };

  const rename = async (from: string, to: string) => {
    if (!(await onRename(from, to))) return;
    toast.success(`Renamed ${from} to ${to}`);
    setTiers((list) => list.map((t) => (t === from ? to : t)));
    setRenaming(null);
  };

  const handleSave = async () => {
    if (await onSave(tiers)) {
      toast.success("Tier order saved");
      onCancel();
    }
  };

  return (
    <>
      <ol className="divide-y rounded-md border">
        {tiers.map((tier, i) => (
          <li key={tier} className="flex items-start gap-2 px-3 py-2">
            <span className="w-5 pt-1.5 text-xs text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            {renaming === tier ? (
              <RenameRow
                tier={tier}
                tiers={tiers}
                saving={saving}
                onRename={(to) => rename(tier, to)}
                onDone={() => setRenaming(null)}
              />
            ) : (
              <>
                <span className="flex-1 truncate pt-1 text-sm">{tier}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setRenaming(tier)}
                  aria-label={`Rename ${tier}`}
                  className="cursor-pointer"
                >
                  <IconPencil className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                  aria-label={`Move ${tier} up`}
                  className="cursor-pointer"
                >
                  <IconArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={i === tiers.length - 1}
                  onClick={() => move(i, i + 1)}
                  aria-label={`Move ${tier} down`}
                  className="cursor-pointer"
                >
                  <IconArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={usedTiers.has(tier)}
                  title={
                    usedTiers.has(tier)
                      ? "A sponsor is in this tier"
                      : undefined
                  }
                  onClick={() => setTiers(tiers.filter((t) => t !== tier))}
                  aria-label={`Remove ${tier}`}
                  className="cursor-pointer text-muted-foreground hover:text-destructive"
                >
                  <IconTrash className="size-4" />
                </Button>
              </>
            )}
          </li>
        ))}
      </ol>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="button"
          loading={saving}
          disabled={renaming !== null}
          onClick={handleSave}
          className="cursor-pointer"
        >
          Save
        </Button>
      </DialogFooter>
    </>
  );
}

export function TierOrderDialog({
  open,
  onOpenChange,
  ...props
}: TierOrderDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tier order</DialogTitle>
          <DialogDescription>
            The public site shows one section per tier, in this order. Add a
            tier by typing a new name when you edit a sponsor. A rename moves
            every sponsor in the tier and saves right away.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <TierOrderList {...props} onCancel={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
