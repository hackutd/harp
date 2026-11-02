import { IconPhotoPlus, IconPlus, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CreatableCombobox } from "@/pages/admin/_shared";
import { fetchHackathonConfig } from "@/pages/hacker/dashboard/api";

import {
  ALLOWED_LOGO_TYPES,
  MAX_LOGO_SOURCE_BYTES,
  ORGANIZER_TIER,
} from "../constants";
import { onsiteWarning } from "../tiers";
import type { Sponsor, SponsorPayload, SponsorPrize } from "../types";
import { OnsiteWarning } from "./TierOrderDialog";

interface SponsorFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sponsor: Sponsor | null;
  /**
   * An organizer challenge (the hackathon's own prize): a hidden sponsor row
   * edited as just its challenge, off the sponsor wall but listed as a track.
   */
  organizer: boolean;
  tiers: string[];
  saving: boolean;
  onSubmit: (payload: SponsorPayload, logoFile?: File) => void;
}

function SponsorForm({
  sponsor,
  organizer,
  tiers,
  saving,
  onSubmit,
  onCancel,
}: {
  sponsor: Sponsor | null;
  organizer: boolean;
  tiers: string[];
  saving: boolean;
  onSubmit: (payload: SponsorPayload, logoFile?: File) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(sponsor?.name ?? "");
  const [tier, setTier] = useState(
    sponsor?.tier ?? (organizer ? ORGANIZER_TIER : "Other Sponsors"),
  );
  const [websiteUrl, setWebsiteUrl] = useState(sponsor?.website_url ?? "");
  const [description, setDescription] = useState(sponsor?.description ?? "");
  const [displayOrder, setDisplayOrder] = useState(sponsor?.display_order ?? 0);
  const [hasChallenge, setHasChallenge] = useState(
    organizer || !!sponsor?.challenge_title,
  );
  const [challengeTitle, setChallengeTitle] = useState(
    sponsor?.challenge_title ?? "",
  );
  const [challengeStatement, setChallengeStatement] = useState(
    sponsor?.challenge_statement ?? "",
  );
  const [resourcesUrl, setResourcesUrl] = useState(
    sponsor?.challenge_resources_url ?? "",
  );
  const [prizes, setPrizes] = useState<SponsorPrize[]>(
    sponsor?.challenge_prizes?.length
      ? sponsor.challenge_prizes
      : [{ place: "1st", prize: "" }],
  );
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string>(
    sponsor?.logo_url ?? "",
  );
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // A new organizer challenge is presented by the hackathon itself.
  useEffect(() => {
    if (!organizer || sponsor) return;
    const controller = new AbortController();
    void fetchHackathonConfig(controller.signal).then((res) => {
      const hackathon = res.data?.hackathon_name;
      if (hackathon) setName((current) => current || hackathon);
    });
    return () => controller.abort();
  }, [organizer, sponsor]);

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
    setLogoPreview(sponsor?.logo_url ?? "");
    if (logoInputRef.current) logoInputRef.current.value = "";
  };

  const updatePrize = (index: number, patch: Partial<SponsorPrize>) => {
    setPrizes((current) =>
      current.map((prize, i) => (i === index ? { ...prize, ...patch } : prize)),
    );
  };

  const addPrize = () => {
    setPrizes((current) => [...current, { place: "", prize: "" }]);
  };

  const removePrize = (index: number) => {
    setPrizes((current) => current.filter((_, i) => i !== index));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !tier) return;
    if (hasChallenge && !challengeTitle.trim()) return;

    // Blank rows are the natural state of a freshly added prize, so drop them
    // rather than failing validation on the server.
    const filledPrizes = prizes
      .map((p) => ({ place: p.place.trim(), prize: p.prize.trim() }))
      .filter((p) => p.place !== "" || p.prize !== "");

    if (
      hasChallenge &&
      filledPrizes.some((p) => p.place === "" || p.prize === "")
    ) {
      toast.error("Every prize needs both a place and a prize.");
      return;
    }

    // Removing the challenge sends it back empty, which clears it.
    onSubmit(
      {
        name: name.trim(),
        tier,
        website_url: websiteUrl.trim(),
        description: description.trim(),
        display_order: displayOrder,
        hidden: organizer,
        challenge_title: hasChallenge ? challengeTitle.trim() : "",
        challenge_statement: hasChallenge ? challengeStatement.trim() : "",
        challenge_resources_url: hasChallenge ? resourcesUrl.trim() : "",
        challenge_prizes: hasChallenge ? filledPrizes : [],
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
        <Label htmlFor="sponsor-name">
          {organizer ? "Presented by" : "Name"}
        </Label>
        <Input
          id="sponsor-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={organizer ? "Hackathon name" : "Sponsor name"}
          required
        />
      </div>
      {!organizer && (
        <>
          <div className="space-y-2">
            <Label htmlFor="sponsor-tier">Tier</Label>
            <CreatableCombobox
              id="sponsor-tier"
              value={tier}
              options={tiers}
              onChange={setTier}
              placeholder="Select tier"
              searchPlaceholder="Search or add a tier"
              maxLength={50}
            />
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
        </>
      )}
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
      {hasChallenge ? (
        <div className="space-y-4 rounded-lg border p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Challenge</span>
            {!organizer && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setHasChallenge(false)}
                className="cursor-pointer text-muted-foreground hover:text-red-500"
              >
                Remove challenge
              </Button>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-title">Title</Label>
            <Input
              id="challenge-title"
              value={challengeTitle}
              onChange={(e) => setChallengeTitle(e.target.value)}
              placeholder="Best Financial Hack"
              maxLength={200}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-statement">Challenge statement</Label>
            <Textarea
              id="challenge-statement"
              value={challengeStatement}
              onChange={(e) => setChallengeStatement(e.target.value)}
              placeholder="Your chance to change the game in fintech."
              rows={5}
            />
            <p className="text-xs text-muted-foreground">
              Line breaks are preserved.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-resources">Resources link</Label>
            <Input
              id="challenge-resources"
              value={resourcesUrl}
              onChange={(e) => setResourcesUrl(e.target.value)}
              placeholder="https://example.com/docs"
              type="url"
            />
          </div>
          <div className="space-y-2">
            <Label>Prizes</Label>
            <div className="space-y-2">
              {prizes.map((prize, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    value={prize.place}
                    onChange={(e) =>
                      updatePrize(index, { place: e.target.value })
                    }
                    placeholder="1st"
                    aria-label={`Prize ${index + 1} place`}
                    maxLength={50}
                    className="w-20 shrink-0"
                  />
                  <Input
                    value={prize.prize}
                    onChange={(e) =>
                      updatePrize(index, { prize: e.target.value })
                    }
                    placeholder="$300 Amazon gift card"
                    aria-label={`Prize ${index + 1} reward`}
                    maxLength={200}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => removePrize(index)}
                    className="cursor-pointer text-muted-foreground hover:text-red-500 shrink-0"
                    aria-label={`Remove prize ${index + 1}`}
                  >
                    <IconX className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addPrize}
              disabled={prizes.length >= 10}
              className="cursor-pointer"
            >
              <IconPlus className="mr-1 size-3" />
              Add prize
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setHasChallenge(true)}
          className="cursor-pointer"
        >
          <IconPlus className="mr-1 size-3" />
          Add challenge
        </Button>
      )}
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
          disabled={!name.trim() || (hasChallenge && !challengeTitle.trim())}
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
  organizer,
  tiers,
  saving,
  onSubmit,
}: SponsorFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {organizer
              ? sponsor
                ? "Edit organizer challenge"
                : "Add organizer challenge"
              : sponsor
                ? "Edit Sponsor"
                : "Add Sponsor"}
          </DialogTitle>
        </DialogHeader>
        {open && (
          <SponsorForm
            key={sponsor?.id ?? "new"}
            sponsor={sponsor}
            organizer={organizer}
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
