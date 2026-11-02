import {
  IconExternalLink,
  IconListNumbers,
  IconPencil,
  IconPhotoPlus,
  IconPlus,
  IconQrcode,
  IconTrash,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { SponsorTierBadge } from "@/components/SponsorTierBadge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FilterTabs, JsonPreviewPopover } from "@/pages/admin/_shared";
import { safeExternalURL } from "@/shared/lib/external-url";
import { downloadBoothQr } from "@/shared/lib/qr-code";
import { cn } from "@/shared/lib/utils";

import { ALLOWED_LOGO_TYPES, MAX_LOGO_SOURCE_BYTES } from "../constants";
import { tierOptions } from "../tiers";
import type { Sponsor, SponsorPayload } from "../types";
import { SponsorFormDialog } from "./SponsorFormDialog";
import { TierOrderDialog } from "./TierOrderDialog";

interface SponsorsTableProps {
  sponsors: Sponsor[];
  tierOrder: string[];
  saving: boolean;
  canEdit: boolean;
  onSaveTierOrder: (tiers: string[]) => Promise<boolean>;
  onRenameTier: (from: string, to: string) => Promise<boolean>;
  onCreateSponsor: (payload: SponsorPayload) => Promise<string | null>;
  onUpdateSponsor: (id: string, payload: SponsorPayload) => Promise<boolean>;
  onDeleteSponsor: (id: string) => Promise<boolean>;
  onUploadLogo: (
    sponsorId: string,
    file: File,
  ) => Promise<{ success: boolean } | null>;
}

export function SponsorsTable({
  sponsors,
  tierOrder,
  saving,
  canEdit,
  onSaveTierOrder,
  onRenameTier,
  onCreateSponsor,
  onUpdateSponsor,
  onDeleteSponsor,
  onUploadLogo,
}: SponsorsTableProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [tierOrderOpen, setTierOrderOpen] = useState(false);
  // Hidden rows are the organizers' own challenges, managed on their own tab.
  const [tab, setTab] = useState<"sponsors" | "organizer">("sponsors");
  const organizerTab = tab === "organizer";
  const wallSponsors = sponsors.filter((s) => !s.hidden);
  const organizerChallenges = sponsors.filter((s) => s.hidden);
  const rows = organizerTab ? organizerChallenges : wallSponsors;
  const tiers = tierOptions(tierOrder, wallSponsors);
  const [editTarget, setEditTarget] = useState<Sponsor | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Sponsor | null>(null);
  const [uploadingLogoId, setUploadingLogoId] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const logoTargetIdRef = useRef<string | null>(null);

  const openCreate = () => {
    setEditTarget(null);
    setFormOpen(true);
  };

  const openEdit = (sponsor: Sponsor) => {
    if (!canEdit) return;
    setEditTarget(sponsor);
    setFormOpen(true);
  };

  // Failures are surfaced by the store via errorAlert, so only success is
  // handled here. Each step reports separately because either can fail.
  const handleSubmit = async (payload: SponsorPayload, logoFile?: File) => {
    const noun = payload.hidden ? "Challenge" : "Sponsor";
    if (editTarget) {
      const success = await onUpdateSponsor(editTarget.id, payload);
      if (!success) return;

      toast.success(`${noun} updated`);
      setFormOpen(false);

      if (logoFile) {
        const result = await onUploadLogo(editTarget.id, logoFile);
        if (result) toast.success("Logo uploaded");
      }
    } else {
      const sponsorId = await onCreateSponsor(payload);
      if (!sponsorId) return;

      toast.success(`${noun} created`);
      setFormOpen(false);

      if (logoFile) {
        const result = await onUploadLogo(sponsorId, logoFile);
        if (result) toast.success("Logo uploaded");
      }
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const success = await onDeleteSponsor(deleteTarget.id);
    if (success)
      toast.success(
        deleteTarget.hidden ? "Challenge deleted" : "Sponsor deleted",
      );
    setDeleteTarget(null);
  };

  const handleLogoClick = (sponsorId: string) => {
    logoTargetIdRef.current = sponsorId;
    logoInputRef.current?.click();
  };

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    const sponsorId = logoTargetIdRef.current;
    if (!file || !sponsorId) return;

    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      toast.error("Unsupported file type. Use PNG, JPEG, WebP, or GIF.");
      return;
    }

    if (file.size > MAX_LOGO_SOURCE_BYTES) {
      toast.error("File too large. Maximum size is 10MB.");
      return;
    }

    setUploadingLogoId(sponsorId);
    const result = await onUploadLogo(sponsorId, file);
    setUploadingLogoId(null);

    if (result) toast.success("Logo uploaded");

    if (logoInputRef.current) logoInputRef.current.value = "";
    logoTargetIdRef.current = null;
  };

  const renderLogoButton = (sponsor: Sponsor) => (
    <button
      type="button"
      className="cursor-pointer relative group/logo disabled:cursor-default"
      onClick={(e) => {
        e.stopPropagation();
        handleLogoClick(sponsor.id);
      }}
      disabled={!canEdit || uploadingLogoId === sponsor.id}
      title={canEdit ? "Click to upload logo" : undefined}
    >
      {uploadingLogoId === sponsor.id ? (
        <Skeleton className="size-10 rounded border" />
      ) : sponsor.logo_url ? (
        <div className="relative">
          <img
            src={sponsor.logo_url}
            alt={sponsor.name}
            className="size-10 rounded object-contain border"
          />
          {canEdit && (
            <div className="absolute inset-0 rounded bg-black/50 opacity-0 group-hover/logo:opacity-100 transition-opacity flex items-center justify-center">
              <IconPhotoPlus className="size-4 text-white" />
            </div>
          )}
        </div>
      ) : (
        <div className="size-10 rounded border border-dashed flex items-center justify-center text-muted-foreground hover:border-foreground hover:text-foreground transition-colors">
          <IconPhotoPlus className="size-4" />
        </div>
      )}
    </button>
  );

  return (
    <>
      <input
        ref={logoInputRef}
        type="file"
        accept={ALLOWED_LOGO_TYPES.join(",")}
        className="hidden"
        onChange={handleLogoFileChange}
      />

      <Card className="overflow-hidden flex flex-col h-full min-h-0">
        <CardHeader className="@container shrink-0 flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FilterTabs
              options={[
                {
                  value: "sponsors",
                  label: "Sponsors",
                  count: wallSponsors.length,
                },
                {
                  value: "organizer",
                  label: "Organizer challenges",
                  count: organizerChallenges.length,
                },
              ]}
              value={tab}
              onValueChange={(v) => setTab(v as "sponsors" | "organizer")}
              aria-label="Sponsors or organizer challenges"
            />
            {organizerTab && (
              <CardDescription className="hidden font-light lg:block">
                The hackathon&apos;s own prizes. Listed as tracks, never on the
                sponsor wall.
              </CardDescription>
            )}
          </div>
          <div className="flex items-center gap-2">
            {saving && <Skeleton className="size-4 rounded-full" />}
            <JsonPreviewPopover path="sponsors" />
            {canEdit && !organizerTab && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setTierOrderOpen(true)}
                className="cursor-pointer"
              >
                <IconListNumbers className="mr-1 size-4" />
                Tier order
              </Button>
            )}
            <Button
              size="sm"
              onClick={openCreate}
              disabled={!canEdit}
              className="cursor-pointer"
            >
              <IconPlus className="mr-1 size-4" />
              {organizerTab ? "Add challenge" : "Add Sponsor"}
            </Button>
          </div>
        </CardHeader>
        {!canEdit && (
          <div className="mx-6 mb-3 shrink-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            A super admin has disabled sponsor editing for admins. You can view
            sponsors but can&apos;t add, edit, or delete them.
          </div>
        )}
        <CardContent className="p-0 flex-1 overflow-hidden">
          <div className="relative overflow-auto h-full p-6 pt-0 pb-3">
            {rows.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                {organizerTab
                  ? 'No organizer challenges yet. Click "Add challenge" for prizes like Best Overall.'
                  : 'No sponsors yet. Click "Add Sponsor" to get started.'}
              </div>
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10">
                  <TableRow>
                    <TableHead className="w-20">Logo</TableHead>
                    <TableHead className="w-48">
                      {organizerTab ? "Presented by" : "Name"}
                    </TableHead>
                    {!organizerTab && <TableHead>Description</TableHead>}
                    <TableHead className={organizerTab ? undefined : "w-56"}>
                      Challenge
                    </TableHead>
                    {!organizerTab && (
                      <TableHead className="w-56">Tier</TableHead>
                    )}
                    <TableHead className="w-20">Order</TableHead>
                    {!organizerTab && (
                      <TableHead className="w-48">Link</TableHead>
                    )}
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((sponsor) => (
                    <TableRow
                      key={sponsor.id}
                      className={cn(
                        "group [&>td]:py-3",
                        canEdit && "cursor-pointer hover:bg-muted/50",
                      )}
                      onClick={canEdit ? () => openEdit(sponsor) : undefined}
                    >
                      <TableCell>{renderLogoButton(sponsor)}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{sponsor.name}</span>
                          {canEdit && (
                            <IconPencil className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                          )}
                        </div>
                      </TableCell>
                      {!organizerTab && (
                        <TableCell>
                          {sponsor.description && (
                            <span className="text-sm text-muted-foreground truncate block max-w-xs">
                              {sponsor.description}
                            </span>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        {sponsor.challenge_title ? (
                          <span className="text-sm block max-w-56 truncate">
                            {sponsor.challenge_title}
                            <span className="text-muted-foreground">
                              {" · "}
                              {sponsor.challenge_prizes.length}{" "}
                              {sponsor.challenge_prizes.length === 1
                                ? "prize"
                                : "prizes"}
                            </span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      {!organizerTab && (
                        <TableCell>
                          <SponsorTierBadge tier={sponsor.tier} exactName />
                        </TableCell>
                      )}
                      <TableCell className="tabular-nums">
                        {sponsor.display_order}
                      </TableCell>
                      {!organizerTab && (
                        <TableCell>
                          {safeExternalURL(sponsor.website_url) && (
                            <TooltipProvider delayDuration={200}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <a
                                    href={
                                      safeExternalURL(sponsor.website_url) ??
                                      undefined
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-muted-foreground hover:text-foreground"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <IconExternalLink className="size-4" />
                                  </a>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">
                                    {sponsor.website_url}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <div className="flex items-center">
                          {!organizerTab && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="cursor-pointer text-muted-foreground hover:text-foreground shrink-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                downloadBoothQr(sponsor.id, sponsor.name);
                              }}
                              title="Download booth QR"
                              aria-label={`Download ${sponsor.name} booth QR`}
                            >
                              <IconQrcode className="size-4" />
                            </Button>
                          )}
                          {canEdit && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="cursor-pointer text-muted-foreground hover:text-red-500 shrink-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(sponsor);
                              }}
                              title="Delete"
                            >
                              <IconTrash className="size-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
      </Card>

      <SponsorFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        sponsor={editTarget}
        organizer={editTarget ? editTarget.hidden : organizerTab}
        tiers={tiers}
        saving={saving}
        onSubmit={handleSubmit}
      />

      <TierOrderDialog
        open={tierOrderOpen}
        onOpenChange={setTierOrderOpen}
        tiers={tiers}
        usedTiers={new Set(wallSponsors.map((s) => s.tier.trim()))}
        saving={saving}
        onSave={onSaveTierOrder}
        onRename={onRenameTier}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.hidden ? "Delete challenge" : "Delete sponsor"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>
                {(deleteTarget?.hidden
                  ? deleteTarget.challenge_title
                  : deleteTarget?.name) ?? "this sponsor"}
              </strong>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 cursor-pointer"
              onClick={handleDelete}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
