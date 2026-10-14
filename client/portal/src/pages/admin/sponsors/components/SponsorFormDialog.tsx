import {
  IconCheck,
  IconPhotoPlus,
  IconPlus,
  IconSelector,
  IconX,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/shared/lib/utils";

import { ALLOWED_LOGO_TYPES, MAX_LOGO_SOURCE_BYTES } from "../constants";
import { onsiteWarning } from "../tiers";
import type { Sponsor, SponsorPayload } from "../types";
import { OnsiteWarning } from "./TierOrderDialog";

/** Pick a tier, or type a name no tier has yet to create one. */
function TierCombobox({
  value,
  tiers,
  onChange,
}: {
  value: string;
  tiers: string[];
  onChange: (tier: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const isNew =
    typed !== "" && !tiers.some((t) => t.toLowerCase() === typed.toLowerCase());

  const pick = (tier: string) => {
    onChange(tier);
    setOpen(false);
    setQuery("");
  };

  return (
    // modal: the list must scroll while it sits inside the sponsor dialog.
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id="sponsor-tier"
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full cursor-pointer justify-between font-normal"
        >
          {value || "Select tier"}
          <IconSelector className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) p-0"
      >
        <Command>
          <CommandInput
            placeholder="Search or add a tier"
            value={query}
            onValueChange={setQuery}
            maxLength={50}
          />
          <CommandList>
            <CommandGroup>
              {tiers.map((tier) => (
                <CommandItem
                  key={tier}
                  value={tier}
                  onSelect={() => pick(tier)}
                >
                  <IconCheck
                    className={cn(
                      "size-4",
                      tier === value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  {tier}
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

interface SponsorFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sponsor: Sponsor | null;
  tiers: string[];
  saving: boolean;
  onSubmit: (payload: SponsorPayload, logoFile?: File) => void;
}

function SponsorForm({
  sponsor,
  tiers,
  saving,
  onSubmit,
  onCancel,
}: {
  sponsor: Sponsor | null;
  tiers: string[];
  saving: boolean;
  onSubmit: (payload: SponsorPayload, logoFile?: File) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(sponsor?.name ?? "");
  const [tier, setTier] = useState(sponsor?.tier ?? "Other Sponsors");
  const [websiteUrl, setWebsiteUrl] = useState(sponsor?.website_url ?? "");
  const [description, setDescription] = useState(sponsor?.description ?? "");
  const [displayOrder, setDisplayOrder] = useState(sponsor?.display_order ?? 0);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string>(
    sponsor?.logo_data
      ? `data:${sponsor.logo_content_type};base64,${sponsor.logo_data}`
      : "",
  );
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const acceptLogoFile = (file: File) => {
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      toast.error("Unsupported file type. Use PNG, JPEG, WebP, or GIF.");
      return;
    }

    if (file.size > MAX_LOGO_SOURCE_BYTES) {
      toast.error("File too large. Maximum size is 10MB.");
      return;
    }

    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => setLogoPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) acceptLogoFile(file);
  };

  const handleLogoDragOver = (e: React.DragEvent<HTMLButtonElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDraggingLogo(true);
  };

  const handleLogoDragLeave = (e: React.DragEvent<HTMLButtonElement>) => {
    // dragleave also fires when moving onto a child; only reset on real exit.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingLogo(false);
  };

  const handleLogoDrop = (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setIsDraggingLogo(false);
    const file = e.dataTransfer.files[0];
    if (file) acceptLogoFile(file);
  };

  const clearLogo = () => {
    setLogoFile(null);
    setLogoPreview(
      sponsor?.logo_data
        ? `data:${sponsor.logo_content_type};base64,${sponsor.logo_data}`
        : "",
    );
    if (logoInputRef.current) logoInputRef.current.value = "";
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !tier) return;

    onSubmit(
      {
        name: name.trim(),
        tier,
        website_url: websiteUrl.trim(),
        description: description.trim(),
        display_order: displayOrder,
      },
      logoFile ?? undefined,
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label>Logo</Label>
        <input
          ref={logoInputRef}
          type="file"
          accept={ALLOWED_LOGO_TYPES.join(",")}
          className="hidden"
          onChange={handleLogoChange}
        />
        <div className="relative">
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            onDragOver={handleLogoDragOver}
            onDragLeave={handleLogoDragLeave}
            onDrop={handleLogoDrop}
            className={`flex h-32 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isDraggingLogo
                ? "border-primary bg-primary/5"
                : "border-muted-foreground/25 hover:border-muted-foreground/50 hover:bg-muted/50"
            }`}
          >
            {logoPreview ? (
              <>
                <img
                  src={logoPreview}
                  alt="Logo preview"
                  className="h-16 max-w-full object-contain"
                />
                <span className="text-xs text-muted-foreground">
                  Drop or click to replace
                </span>
              </>
            ) : (
              <>
                <IconPhotoPlus className="size-4 text-muted-foreground" />
                <span className="text-sm font-medium">
                  {isDraggingLogo
                    ? "Drop to upload"
                    : "Drop logo here or click to browse"}
                </span>
                <span className="text-xs text-muted-foreground">
                  PNG, JPEG, WebP, or GIF · max 10MB
                </span>
              </>
            )}
          </button>
          {logoFile && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={clearLogo}
              aria-label="Remove selected logo"
              className="absolute right-1.5 top-1.5 cursor-pointer text-muted-foreground hover:text-foreground"
            >
              <IconX className="size-4" />
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sponsor-name">Name</Label>
        <Input
          id="sponsor-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Sponsor name"
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sponsor-tier">Tier</Label>
        <TierCombobox value={tier} tiers={tiers} onChange={setTier} />
        {sponsor && (
          <OnsiteWarning message={onsiteWarning(sponsor.tier, tier)} />
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="sponsor-website">Website URL</Label>
        <Input
          id="sponsor-website"
          value={websiteUrl}
          onChange={(e) => setWebsiteUrl(e.target.value)}
          placeholder="https://example.com"
          type="url"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sponsor-description">Description</Label>
        <Textarea
          id="sponsor-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Brief description"
          rows={3}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sponsor-order">Display Order</Label>
        <Input
          id="sponsor-order"
          type="number"
          min={0}
          value={displayOrder}
          onChange={(e) => setDisplayOrder(Number(e.target.value))}
        />
      </div>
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
          type="submit"
          loading={saving}
          disabled={!name.trim()}
          className="cursor-pointer"
        >
          {sponsor ? "Save" : "Create"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SponsorFormDialog({
  open,
  onOpenChange,
  sponsor,
  tiers,
  saving,
  onSubmit,
}: SponsorFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{sponsor ? "Edit Sponsor" : "Add Sponsor"}</DialogTitle>
        </DialogHeader>
        {open && (
          <SponsorForm
            key={sponsor?.id ?? "new"}
            sponsor={sponsor}
            tiers={tiers}
            saving={saving}
            onSubmit={onSubmit}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
