import { IconId, IconUsers, IconX } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  formatClock,
  type HardwareItem,
  type HardwareRequest,
  memberName,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { useHardwareStore } from "../store";
import {
  availableFor,
  defaultApproval,
  defaultCheckout,
  outstanding,
} from "../utils";

export type RequestAction = "approve" | "reject" | "checkout" | "return";

interface QuantityRowProps {
  name: string;
  hint: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  onRemove?: () => void;
}

function QuantityRow({
  name,
  hint,
  value,
  max,
  onChange,
  onRemove,
}: QuantityRowProps) {
  const over = value > max;
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{name}</p>
        <p
          className={cn(
            "text-xs",
            over ? "text-red-600" : "text-muted-foreground",
          )}
        >
          {over ? `Only ${max} available` : hint}
        </p>
      </div>
      <Input
        type="number"
        min={0}
        max={Math.max(max, value)}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
        aria-label={`${name} quantity`}
        aria-invalid={over}
        className="w-20 text-right"
      />
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
        >
          <IconX className="size-4" />
        </Button>
      )}
    </div>
  );
}

function toLines(quantities: Record<string, number>) {
  return Object.entries(quantities).map(([item_id, quantity]) => ({
    item_id,
    quantity,
  }));
}

function total(quantities: Record<string, number>): number {
  return Object.values(quantities).reduce((sum, n) => sum + n, 0);
}

interface FormProps {
  request: HardwareRequest;
  items: HardwareItem[];
  onDone: () => void;
}

function ApproveForm({ request, items, onDone }: FormProps) {
  const approve = useHardwareStore((s) => s.approve);
  const saving = useHardwareStore((s) => s.saving);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [qty, setQty] = useState(() => defaultApproval(request, items));
  const [note, setNote] = useState(
    request.status === "approved" ? request.decision_note : "",
  );
  const asked = request.lines.filter((l) => l.requested > 0);
  const over = asked.some(
    (l) => (qty[l.item_id] ?? 0) > availableFor(byId.get(l.item_id), request),
  );

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await approve(request.id, toLines(qty), note)) !== "failed") {
          onDone();
        }
      }}
    >
      <div className="divide-y">
        {asked.map((line) => {
          const max = availableFor(byId.get(line.item_id), request);
          return (
            <QuantityRow
              key={line.item_id}
              name={line.name}
              hint={`Asked for ${line.requested} · ${max} available`}
              value={qty[line.item_id] ?? 0}
              max={max}
              onChange={(v) => setQty({ ...qty, [line.item_id]: v })}
            />
          );
        })}
      </div>
      <div className="space-y-2">
        <Label htmlFor="approve-note">Note to the team</Label>
        <Textarea
          id="approve-note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional, shown in the email"
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={saving}
          disabled={over || total(qty) === 0}
        >
          Approve and notify team
        </Button>
      </DialogFooter>
    </form>
  );
}

function RejectForm({ request, onDone }: FormProps) {
  const reject = useHardwareStore((s) => s.reject);
  const saving = useHardwareStore((s) => s.saving);
  const [note, setNote] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await reject(request.id, note)) !== "failed") onDone();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="reject-note">Note to the team</Label>
        <Textarea
          id="reject-note"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. We're out of Pis, but an ESP32 would work for this."
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" loading={saving}>
          {request.status === "approved" ? "Release hold" : "Reject"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function CheckoutForm({ request, items, onDone }: FormProps) {
  const checkout = useHardwareStore((s) => s.checkout);
  const saving = useHardwareStore((s) => s.saving);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [qty, setQty] = useState(() => defaultCheckout(request));
  const [license, setLicense] = useState(false);
  const [holder, setHolder] = useState(request.members[0]?.user_id ?? "");
  const [slot, setSlot] = useState("");
  const [notes, setNotes] = useState("");
  // Each teammate's own license, for hardware that needs the whole team's.
  const [teamLicenses, setTeamLicenses] = useState<
    Record<string, { collected: boolean; slot: string }>
  >({});
  const needsTeam = Object.entries(qty).some(
    ([id, n]) =>
      n > 0 &&
      (byId.get(id)?.requires_team_licenses ??
        request.lines.find((l) => l.item_id === id)?.requires_team_licenses),
  );
  const teamCollected = request.members.every(
    (m) => teamLicenses[m.user_id]?.collected,
  );
  const setTeamLicense = (
    userID: string,
    change: Partial<{ collected: boolean; slot: string }>,
  ) =>
    setTeamLicenses((prev) => ({
      ...prev,
      [userID]: {
        ...(prev[userID] ?? { collected: false, slot: "" }),
        ...change,
      },
    }));

  const addable = items.filter(
    (i) => !(i.id in qty) && availableFor(i, request) > 0,
  );
  const over = Object.entries(qty).some(
    ([id, n]) => n > availableFor(byId.get(id), request),
  );

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await checkout(
          request.id,
          needsTeam
            ? {
                items: toLines(qty),
                team_licenses: request.members.map((m) => ({
                  user_id: m.user_id,
                  slot: teamLicenses[m.user_id]?.slot ?? "",
                })),
                notes,
              }
            : {
                items: toLines(qty),
                license_collected: license,
                license_user_id: holder,
                license_slot: slot,
                notes,
              },
        );
        if (result !== "failed") onDone();
      }}
    >
      {request.expired && request.pickup_by && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          The hold lapsed at {formatClock(request.pickup_by)}. Stock is checked
          again when you save.
        </p>
      )}

      <div>
        <Label>Handing over</Label>
        <div className="divide-y">
          {Object.entries(qty).map(([id, n]) => {
            const item = byId.get(id);
            const line = request.lines.find((l) => l.item_id === id);
            const max = availableFor(item, request);
            return (
              <QuantityRow
                key={id}
                name={item?.name ?? line?.name ?? "Unknown item"}
                hint={
                  line?.approved
                    ? `Approved ${line.approved} · ${max} available`
                    : `Not approved · ${max} available`
                }
                value={n}
                max={max}
                onChange={(v) => setQty({ ...qty, [id]: v })}
                onRemove={() => {
                  const next = { ...qty };
                  delete next[id];
                  setQty(next);
                }}
              />
            );
          })}
        </div>
        {addable.length > 0 && (
          <Select value="" onValueChange={(id) => setQty({ ...qty, [id]: 1 })}>
            <SelectTrigger className="mt-2 w-full">
              <SelectValue placeholder="Add another item" />
            </SelectTrigger>
            <SelectContent
              position="popper"
              align="start"
              matchTriggerHeight={false}
            >
              {addable.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name} ({availableFor(i, request)} available)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {needsTeam ? (
        <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <IconUsers className="size-4" />
            Every teammate&apos;s driver&apos;s license
          </p>
          <p className="text-xs text-muted-foreground">
            Some of this hardware is lent only against the whole team&apos;s
            licenses. Collect one from each of the {request.members.length}{" "}
            {request.members.length === 1 ? "person" : "people"} below, or take
            those items off to hand over the rest with one license.
          </p>
          <div className="divide-y">
            {request.members.map((m) => (
              <div
                key={m.user_id}
                className="grid grid-cols-[1fr_6rem] items-center gap-3 py-2"
              >
                <label className="flex min-w-0 items-center gap-2 text-sm">
                  <Checkbox
                    checked={teamLicenses[m.user_id]?.collected ?? false}
                    onCheckedChange={(v) =>
                      setTeamLicense(m.user_id, { collected: v === true })
                    }
                    aria-label={`${memberName(m)}'s license collected`}
                  />
                  <span className="truncate">{memberName(m)}</span>
                </label>
                <Input
                  aria-label={`Bin or slot for ${memberName(m)}'s license`}
                  maxLength={40}
                  value={teamLicenses[m.user_id]?.slot ?? ""}
                  onChange={(e) =>
                    setTeamLicense(m.user_id, { slot: e.target.value })
                  }
                  placeholder="Slot"
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Only whose license it is and where it&apos;s kept are saved, never
            the license number.
          </p>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox
              checked={license}
              onCheckedChange={(v) => setLicense(v === true)}
            />
            <IconId className="size-4" />
            Driver&apos;s license collected
          </label>
          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Whose license</Label>
              <Select value={holder} onValueChange={setHolder}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pick a teammate" />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  align="start"
                  matchTriggerHeight={false}
                >
                  {request.members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {memberName(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="license-slot" className="text-xs">
                Bin or slot
              </Label>
              <Input
                id="license-slot"
                maxLength={40}
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
                placeholder="B4"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Only whose license it is and where it&apos;s kept are saved, never
            the license number.
          </p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="checkout-notes">Notes</Label>
        <Textarea
          id="checkout-notes"
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional, for the desk only"
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={saving}
          disabled={
            (needsTeam ? !teamCollected : !license || !holder) ||
            over ||
            total(qty) === 0
          }
        >
          Check out
        </Button>
      </DialogFooter>
    </form>
  );
}

function ReturnForm({ request, onDone }: FormProps) {
  const returnItems = useHardwareStore((s) => s.returnItems);
  const saving = useHardwareStore((s) => s.saving);
  const lent = request.lines.filter((l) => l.checked_out > 0);
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      lent.filter((l) => !l.consumable).map((l) => [l.item_id, outstanding(l)]),
    ),
  );
  const [licenseBack, setLicenseBack] = useState(!request.license_returned_at);
  // A team checkout holds a license per teammate instead of the one.
  const teamCheckout = request.members.some((m) => m.license_collected_at);
  // Teammates' own licenses still at the desk, all ticked to hand back.
  const heldLicenses = request.members.filter(
    (m) => m.license_collected_at && !m.license_returned_at,
  );
  const [teamBack, setTeamBack] = useState<ReadonlySet<string>>(
    () => new Set(heldLicenses.map((m) => m.user_id)),
  );
  const [closeChoice, setCloseChoice] = useState<boolean | null>(null);
  const [notes, setNotes] = useState(request.return_notes ?? "");
  const holder = request.members.find(
    (m) => m.user_id === request.license_user_id,
  );
  const missing = lent.reduce(
    (sum, l) => sum + Math.max(0, outstanding(l) - (qty[l.item_id] ?? 0)),
    0,
  );
  // Closing writes off whatever is still out, so it only starts ticked when
  // everything is back. A tick or untick by hand sticks.
  const close = closeChoice ?? missing === 0;

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await returnItems(request.id, {
          items: toLines(qty),
          license_returned: licenseBack && !teamCheckout,
          ...(teamCheckout && { team_licenses_returned: [...teamBack] }),
          close,
          notes,
        });
        if (result !== "failed") onDone();
      }}
    >
      <div className="divide-y">
        {lent.map((line) =>
          line.consumable ? (
            <div key={line.item_id} className="py-2">
              <p className="text-sm font-medium">{line.name}</p>
              <p className="text-xs text-muted-foreground">
                {line.checked_out} handed out · consumable, not expected back
              </p>
            </div>
          ) : (
            <QuantityRow
              key={line.item_id}
              name={line.name}
              hint={`${line.returned} of ${line.checked_out} back so far`}
              value={qty[line.item_id] ?? 0}
              max={outstanding(line)}
              onChange={(v) => setQty({ ...qty, [line.item_id]: v })}
            />
          ),
        )}
      </div>

      {heldLicenses.map((m) => (
        <label key={m.user_id} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={teamBack.has(m.user_id)}
            onCheckedChange={(v) =>
              setTeamBack((prev) => {
                const next = new Set(prev);
                if (v === true) next.add(m.user_id);
                else next.delete(m.user_id);
                return next;
              })
            }
          />
          License handed back
          <span className="text-muted-foreground">
            to {memberName(m)}
            {m.license_slot ? ` (from ${m.license_slot})` : ""}
          </span>
        </label>
      ))}
      {!request.license_returned_at && !teamCheckout && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={licenseBack}
            onCheckedChange={(v) => setLicenseBack(v === true)}
          />
          License handed back
          {holder && (
            <span className="text-muted-foreground">
              to {memberName(holder)}
              {request.license_slot ? ` (from ${request.license_slot})` : ""}
            </span>
          )}
        </label>
      )}
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={close}
          onCheckedChange={(v) => setCloseChoice(v === true)}
        />
        Close the request
      </label>
      {close && missing > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {missing} {missing === 1 ? "unit isn't" : "units aren't"} back.
          Closing now counts {missing === 1 ? "it" : "them"} as missing, so{" "}
          {missing === 1 ? "it stays" : "they stay"} off the shelf.
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="return-notes">Notes</Label>
        <Textarea
          id="return-notes"
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Damage, anything missing"
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={saving}>
          {close ? "Return and close" : "Record return"}
        </Button>
      </DialogFooter>
    </form>
  );
}

const TITLES: Record<RequestAction, (r: HardwareRequest) => [string, string]> =
  {
    approve: (r) => [
      r.status === "approved" ? "Approve again" : "Approve request",
      r.lines.some((l) => l.requires_team_licenses)
        ? "We hold these for one hour from now and email every teammate. Some of it needs every teammate's driver's license, so the whole team must come to pick up."
        : "We hold these for one hour from now and email every teammate to pick them up with a driver's license.",
    ],
    reject: (r) =>
      r.status === "approved"
        ? [
            "Release hold",
            "The hardware goes back on the shelf, and the team gets an email and a notification.",
          ]
        : [
            "Reject request",
            "The team gets an email and a notification. Add a note so they know what to try instead.",
          ],
    checkout: () => [
      "Check out",
      "Record what leaves the desk. Change quantities or add items if the team needs something different.",
    ],
    return: () => [
      "Return hardware",
      "Record what came back. Leave the request open if more is coming later.",
    ],
  };

const FORMS: Record<RequestAction, (props: FormProps) => React.ReactNode> = {
  approve: ApproveForm,
  reject: RejectForm,
  checkout: CheckoutForm,
  return: ReturnForm,
};

interface RequestActionDialogProps {
  action: RequestAction | null;
  request: HardwareRequest | null;
  onClose: () => void;
}

export function RequestActionDialog({
  action,
  request,
  onClose,
}: RequestActionDialogProps) {
  const items = useHardwareStore((s) => s.items);
  const open = action !== null && request !== null;
  const [title, description] =
    action && request ? TITLES[action](request) : ["", ""];
  const Form = action ? FORMS[action] : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {Form && request && (
          <Form
            key={`${action}-${request.id}`}
            request={request}
            items={items}
            onDone={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
