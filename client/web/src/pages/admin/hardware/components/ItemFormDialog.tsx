import { IconPhotoPlus, IconTrash } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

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
import { Textarea } from "@/components/ui/textarea";
import { CreatableCombobox } from "@/pages/admin/_shared";
import type { HardwareItem } from "@/shared/lib/hardware";

import { ALLOWED_PHOTO_TYPES, MAX_PHOTO_SOURCE_BYTES } from "../constants";
import type { HardwareItemPayload } from "../types";
import { committed } from "../utils";

const DESCRIPTION_MAX = 160;

interface ItemFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: HardwareItem | null;
  categories: string[];
  saving: boolean;
  onSubmit: (
    payload: HardwareItemPayload,
    photo: File | null,
    removePhoto: boolean,
  ) => void;
}

function ItemForm({
  item,
  categories,
  saving,
  onSubmit,
  onCancel,
}: Omit<ItemFormDialogProps, "open" | "onOpenChange"> & {
  onCancel: () => void;
}) {
  const [form, setForm] = useState<HardwareItemPayload>({
    name: item?.name ?? "",
    category: item?.category ?? "",
    description: item?.description ?? "",
    part_number: item?.part_number ?? "",
    quantity: item?.quantity ?? 1,
    consumable: item?.consumable ?? false,
    hidden: item?.hidden ?? false,
    requires_team_licenses: item?.requires_team_licenses ?? false,
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState(item?.photo_url ?? "");
  const [removePhoto, setRemovePhoto] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const update = <K extends keyof HardwareItemPayload>(
    key: K,
    value: HardwareItemPayload[K],
  ) => setForm((f) => ({ ...f, [key]: value }));

  const pickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      toast.error("Use a PNG, JPEG, WebP or GIF.");
      return;
    }
    if (file.size > MAX_PHOTO_SOURCE_BYTES) {
      toast.error("That file is over 10 MB.");
      return;
    }
    setPhoto(file);
    setRemovePhoto(false);
    setPreview(URL.createObjectURL(file));
  };

  const spokenFor = item ? committed(item) : 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(form, photo, removePhoto);
      }}
    >
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
          aria-label="Choose a photo"
        >
          {preview ? (
            <img src={preview} alt="" className="size-full object-cover" />
          ) : (
            <IconPhotoPlus className="size-6" />
          )}
        </button>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>Optional photo. Items without one show their category icon.</p>
          {preview && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 text-muted-foreground"
              onClick={() => {
                setPhoto(null);
                setPreview("");
                setRemovePhoto(!!item?.photo_url);
              }}
            >
              <IconTrash className="size-4" />
              Remove photo
            </Button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED_PHOTO_TYPES.join(",")}
          className="hidden"
          onChange={pickPhoto}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="hw-name">Name</Label>
        <Input
          id="hw-name"
          required
          maxLength={120}
          value={form.name}
          onChange={(e) => update("name", e.target.value)}
          placeholder="Raspberry Pi 5 (4GB)"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="hw-category">Category</Label>
          <CreatableCombobox
            id="hw-category"
            value={form.category}
            options={categories}
            onChange={(c) => update("category", c)}
            placeholder="Pick a category"
            searchPlaceholder="Search or add a category"
            maxLength={60}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="hw-part">Part number</Label>
          <Input
            id="hw-part"
            maxLength={80}
            value={form.part_number}
            onChange={(e) => update("part_number", e.target.value)}
            placeholder="Optional"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="hw-description">Short description</Label>
          <span className="text-xs text-muted-foreground tabular-nums">
            {form.description.length}/{DESCRIPTION_MAX}
          </span>
        </div>
        <Textarea
          id="hw-description"
          rows={2}
          maxLength={DESCRIPTION_MAX}
          value={form.description}
          onChange={(e) => update("description", e.target.value)}
          placeholder="What hackers usually build with it"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="hw-quantity">Quantity on hand</Label>
        <Input
          id="hw-quantity"
          type="number"
          min={0}
          max={10000}
          required
          value={form.quantity}
          onChange={(e) => update("quantity", Number(e.target.value))}
          className="w-32"
        />
        <p className="text-xs text-muted-foreground">
          Count lendable units: a 2-pack of ESP32s is 2.
        </p>
        {form.quantity < spokenFor && (
          <p className="text-xs text-amber-600">
            {spokenFor} are held, out or gone already, so none will show as
            available until this goes back up.
          </p>
        )}
      </div>

      <div className="space-y-3">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={form.consumable}
            onCheckedChange={(v) => update("consumable", v === true)}
            className="mt-0.5"
          />
          <span>
            Consumable
            <span className="block text-xs text-muted-foreground">
              Handed out, not lent: wires, resistors, batteries, filament.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={form.requires_team_licenses}
            onCheckedChange={(v) =>
              update("requires_team_licenses", v === true)
            }
            className="mt-0.5"
          />
          <span>
            Whole team&apos;s licenses
            <span className="block text-xs text-muted-foreground">
              Lent only against every teammate&apos;s driver&apos;s license, not
              just one. For pricey kit like robots and headsets.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={form.hidden}
            onCheckedChange={(v) => update("hidden", v === true)}
            className="mt-0.5"
          />
          <span>
            Hidden from hackers
            <span className="block text-xs text-muted-foreground">
              For items you&apos;re not lending yet, or ones already requested
              that can&apos;t be deleted.
            </span>
          </span>
        </label>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={saving} disabled={!form.name.trim()}>
          {item ? "Save" : "Add item"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ItemFormDialog({
  open,
  onOpenChange,
  ...props
}: ItemFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.item ? "Edit item" : "Add item"}</DialogTitle>
          <DialogDescription>
            Hackers see the name, photo, description and how many are left.
          </DialogDescription>
        </DialogHeader>
        {/* Keyed so reopening on another item starts from its values. */}
        <ItemForm
          key={props.item?.id ?? "new"}
          {...props}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
