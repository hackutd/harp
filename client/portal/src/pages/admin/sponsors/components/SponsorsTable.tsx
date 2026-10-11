import {
  IconExternalLink,
  IconPencil,
  IconPhotoPlus,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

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
import { Badge } from "@/components/ui/badge";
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
import { JsonPreviewPopover } from "@/pages/admin/_shared";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import { cn } from "@/shared/lib/utils";

import { ALLOWED_LOGO_TYPES, MAX_LOGO_SOURCE_BYTES } from "../constants";
import type { Sponsor, SponsorPayload } from "../types";
import { SponsorFormDialog } from "./SponsorFormDialog";

const tierColors: Record<string, string> = {
  Title: BADGE_COLORS.red,
  Platinum: BADGE_COLORS.purple,
  Gold: BADGE_COLORS.orange,
  Silver: BADGE_COLORS.neutral,
  Bronze: BADGE_COLORS.orange,
  "Other Sponsors": BADGE_COLORS.blue,
  "Also Thanking": BADGE_COLORS.green,
};

interface SponsorsTableProps {
  sponsors: Sponsor[];
  saving: boolean;
  canEdit: boolean;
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
  saving,
  canEdit,
  onCreateSponsor,
  onUpdateSponsor,
  onDeleteSponsor,
  onUploadLogo,
}: SponsorsTableProps) {
  const [formOpen, setFormOpen] = useState(false);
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
    if (editTarget) {
      const success = await onUpdateSponsor(editTarget.id, payload);
      if (!success) return;

      toast.success("Sponsor updated");
      setFormOpen(false);

      if (logoFile) {
        const result = await onUploadLogo(editTarget.id, logoFile);
        if (result) toast.success("Logo uploaded");
      }
    } else {
      const sponsorId = await onCreateSponsor(payload);
      if (!sponsorId) return;

      toast.success("Sponsor created");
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
    if (success) toast.success("Sponsor deleted");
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
      ) : sponsor.logo_data ? (
        <div className="relative">
          <img
            src={`data:${sponsor.logo_content_type};base64,${sponsor.logo_data}`}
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
        <CardHeader className="shrink-0 flex flex-row items-center justify-between">
          <CardDescription className="font-light">
            {sponsors.length} sponsor(s) configured
          </CardDescription>
          <div className="flex items-center gap-2">
            {saving && <Skeleton className="size-4 rounded-full" />}
            <JsonPreviewPopover path="sponsors" />
            <Button
              size="sm"
              onClick={openCreate}
              disabled={!canEdit}
              className="cursor-pointer"
            >
              <IconPlus className="mr-1 size-4" />
              Add Sponsor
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
            {sponsors.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                No sponsors yet. Click &quot;Add Sponsor&quot; to get started.
              </div>
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10">
                  <TableRow>
                    <TableHead className="w-20">Logo</TableHead>
                    <TableHead className="w-48">Name</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="w-56">Tier</TableHead>
                    <TableHead className="w-20">Order</TableHead>
                    <TableHead className="w-48">Link</TableHead>
                    <TableHead className="w-16" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sponsors.map((sponsor) => (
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
                      <TableCell>
                        {sponsor.description && (
                          <span className="text-sm text-muted-foreground truncate block max-w-xs">
                            {sponsor.description}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={`text-xs px-1.5 py-0 ${tierColors[sponsor.tier] ?? BADGE_COLORS.blue}`}
                        >
                          {sponsor.tier}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {sponsor.display_order}
                      </TableCell>
                      <TableCell>
                        {sponsor.website_url && (
                          <TooltipProvider delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <a
                                  href={sponsor.website_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-muted-foreground hover:text-foreground"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <IconExternalLink className="size-4" />
                                </a>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-xs">{sponsor.website_url}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </TableCell>
                      <TableCell>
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
        saving={saving}
        onSubmit={handleSubmit}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete sponsor</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deleteTarget?.name ?? "this sponsor"}</strong>? This
              action cannot be undone.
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
