import {
  IconExternalLink,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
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
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";

import { ExistingAccountsDialog } from "./components/ExistingAccountsDialog";
import { useSponsorPortalStore } from "./store";
import type {
  ExistingUser,
  SponsorAccess,
  SponsorPortalSettings,
} from "./types";

// Radix Select has no empty value, so "no field" needs a stand-in.
const NONE = "__none__";
// Name and email are always shown, so they are not offered as fields.
const ALWAYS_SHOWN = new Set(["first_name", "last_name"]);

interface FormState {
  sponsorId: string;
  kind: "domain" | "email";
  value: string;
  /** YYYY-MM-DD in local time; access ends at the end of that day. */
  expires: string;
  onsiteInterviews: boolean;
}

/** Tiers that always get on-site interviews; matches CanInterviewOnsite. */
function tierHasOnsite(tier: string | undefined): boolean {
  const t = tier?.toLowerCase();
  return t === "title" || t === "platinum";
}

function localDate(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

function emptyForm(): FormState {
  const inThirtyDays = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return {
    sponsorId: "",
    kind: "domain",
    value: "",
    expires: localDate(inThirtyDays),
    onsiteInterviews: false,
  };
}

function isExpired(access: SponsorAccess): boolean {
  return new Date(access.expires_at).getTime() <= Date.now();
}

export default function SponsorPortalPage() {
  const access = useSponsorPortalStore((s) => s.access);
  const settings = useSponsorPortalStore((s) => s.settings);
  const fields = useSponsorPortalStore((s) => s.fields);
  const sponsors = useSponsorPortalStore((s) => s.sponsors);
  const loading = useSponsorPortalStore((s) => s.loading);
  const saving = useSponsorPortalStore((s) => s.saving);
  const fetch = useSponsorPortalStore((s) => s.fetch);
  const saveSettings = useSponsorPortalStore((s) => s.saveSettings);
  const createAccess = useSponsorPortalStore((s) => s.createAccess);
  const updateAccess = useSponsorPortalStore((s) => s.updateAccess);
  const deleteAccess = useSponsorPortalStore((s) => s.deleteAccess);
  const existingAccounts = useSponsorPortalStore((s) => s.existingAccounts);
  const switchingUserId = useSponsorPortalStore((s) => s.switchingUserId);
  const dismissExistingAccounts = useSponsorPortalStore(
    (s) => s.dismissExistingAccounts,
  );
  const makeSponsor = useSponsorPortalStore((s) => s.makeSponsor);

  const [draft, setDraft] = useState<SponsorPortalSettings | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SponsorAccess | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [deleting, setDeleting] = useState<SponsorAccess | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(controller.signal);
    return () => controller.abort();
  }, [fetch]);

  // Edit a copy so unsaved changes can be told apart from the saved settings.
  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const tierIncludesOnsite = tierHasOnsite(
    sponsors.find((s) => s.id === form.sponsorId)?.tier,
  );
  const checkboxFields = fields.filter((f) => f.type === "checkbox");
  const selectFields = fields.filter((f) => f.type === "select");
  const interestOptions =
    fields.find((f) => f.id === draft?.interest_field)?.options ?? [];
  const offeredFields = fields.filter(
    (f) => !ALWAYS_SHOWN.has(f.id) && f.id !== draft?.consent_field,
  );
  const dirty =
    draft !== null &&
    settings !== null &&
    JSON.stringify(draft) !== JSON.stringify(settings);

  const toggleField = (id: string, checked: boolean) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            visible_fields: checked
              ? [...d.visible_fields, id]
              : d.visible_fields.filter((f) => f !== id),
          }
        : d,
    );

  const handleSaveSettings = async () => {
    if (!draft) return;
    // Keep only fields still on the form, in form order.
    const visible = fields
      .filter((f) => draft.visible_fields.includes(f.id))
      .map((f) => f.id);
    if (await saveSettings({ ...draft, visible_fields: visible })) {
      toast.success("Sponsor portal settings saved");
    }
  };

  const handleStartCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setDialogOpen(true);
  };

  const handleStartEdit = (entry: SponsorAccess) => {
    setEditing(entry);
    setForm({
      sponsorId: entry.sponsor_id,
      kind: entry.domain ? "domain" : "email",
      value: entry.domain ?? entry.email ?? "",
      expires: localDate(new Date(entry.expires_at)),
      onsiteInterviews: entry.onsite_interviews,
    });
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    const value = form.value.trim();
    if (!form.sponsorId) {
      toast.error("Pick a sponsor");
      return;
    }
    if (!value || !form.expires) {
      toast.error(
        `Enter ${form.kind === "domain" ? "a domain" : "an email"} and an expiry date`,
      );
      return;
    }
    const payload = {
      sponsor_id: form.sponsorId,
      [form.kind]: value,
      expires_at: new Date(`${form.expires}T23:59:59`).toISOString(),
      onsite_interviews: form.onsiteInterviews,
    };
    const ok = editing
      ? await updateAccess(editing.id, payload)
      : await createAccess(payload);
    if (ok) {
      toast.success(editing ? "Access updated" : "Access added");
      setDialogOpen(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    if (await deleteAccess(deleting.id)) {
      toast.success("Access removed");
    }
    setDeleteOpen(false);
  };

  const handleMakeSponsor = async (user: ExistingUser) => {
    if (await makeSponsor(user.id)) {
      toast.success(`${user.email} is now a sponsor`);
    }
  };

  if (loading && !settings) {
    return <Skeleton className="h-72 w-full" />;
  }

  return (
    <div className="flex flex-col gap-4 overflow-y-auto min-h-0">
      <Card>
        <CardHeader>
          <CardTitle>Sponsor access</CardTitle>
          <CardDescription>
            Anyone signing in with a listed email, or any email on a listed
            domain, gets the sponsor portal until the expiry date. Removing a
            row cuts access straight away. Existing accounts keep their role: a
            hacker is offered the switch when they next open the app, and you
            can switch them yourself when you add the access or in Users.
          </CardDescription>
          <CardAction>
            <Button size="sm" onClick={handleStartCreate} disabled={saving}>
              <IconPlus className="size-4" />
              Add access
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {access.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No sponsors have access yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sponsor</TableHead>
                  <TableHead>Email or domain</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {access.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {entry.sponsor_name}
                        {(entry.onsite_interviews ||
                          tierHasOnsite(entry.sponsor_tier)) && (
                          <Badge className={BADGE_COLORS.blue}>
                            On-site interviews
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {entry.domain ? `@${entry.domain}` : entry.email}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {new Date(entry.expires_at).toLocaleDateString()}
                        {isExpired(entry) ? (
                          <Badge className={BADGE_COLORS.neutral}>
                            Expired
                          </Badge>
                        ) : (
                          <Badge className={BADGE_COLORS.green}>Active</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit access for ${entry.domain ?? entry.email}`}
                          onClick={() => handleStartEdit(entry)}
                          disabled={saving}
                        >
                          <IconPencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove access for ${entry.domain ?? entry.email}`}
                          onClick={() => {
                            setDeleting(entry);
                            setDeleteOpen(true);
                          }}
                          disabled={saving}
                        >
                          <IconTrash className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {draft && (
        <Card>
          <CardHeader>
            <CardTitle>What sponsors see</CardTitle>
            <CardDescription>
              Sponsors see every submitted applicant who ticked the consent
              question, with their name, email, resume, check-in, and the fields
              below.
            </CardDescription>
            <CardAction>
              <Button asChild variant="outline" size="sm">
                <Link to="/sponsor">
                  <IconExternalLink className="size-4" />
                  Preview portal
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-5">
            {!draft.consent_field && (
              <Alert>
                <AlertDescription>
                  Pick the consent question, or sponsors see no applicants.
                </AlertDescription>
              </Alert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="consent-field">Consent question</Label>
              <Select
                value={draft.consent_field || NONE}
                onValueChange={(value) =>
                  setDraft({
                    ...draft,
                    consent_field: value === NONE ? "" : value,
                  })
                }
              >
                <SelectTrigger id="consent-field" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None (show nobody)</SelectItem>
                  {checkboxFields.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      <span className="truncate">{f.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                A checkbox on the application form.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="interest-field">Interest question</Label>
                <Select
                  value={draft.interest_field || NONE}
                  onValueChange={(value) => {
                    const field = selectFields.find((f) => f.id === value);
                    setDraft({
                      ...draft,
                      interest_field: field?.id ?? "",
                      interest_option: field?.options?.[0] ?? "",
                    });
                  }}
                >
                  <SelectTrigger id="interest-field" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>
                      None (no Interest filter)
                    </SelectItem>
                    {selectFields.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        <span className="truncate">{f.label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Sponsors get an Interest filter, on by default, for applicants
                  who gave this answer and submitted by the priority deadline.
                </p>
              </div>
              {draft.interest_field && (
                <div className="space-y-1.5">
                  <Label htmlFor="interest-option">Interested answer</Label>
                  <Select
                    value={draft.interest_option}
                    onValueChange={(value) =>
                      setDraft({ ...draft, interest_option: value })
                    }
                  >
                    <SelectTrigger id="interest-option" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {interestOptions.map((option) => (
                        <SelectItem key={option} value={option}>
                          <span className="truncate">{option}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label>Visible fields</Label>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {offeredFields.map((f) => {
                  const id = `visible-${f.id}`;
                  return (
                    <div key={f.id} className="flex items-start gap-2">
                      <Checkbox
                        id={id}
                        checked={draft.visible_fields.includes(f.id)}
                        onCheckedChange={(checked) =>
                          toggleField(f.id, checked === true)
                        }
                      />
                      <Label
                        htmlFor={id}
                        className="font-normal leading-snug line-clamp-2"
                      >
                        {f.label}
                      </Label>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setDraft(settings)}
                disabled={!dirty || saving}
              >
                Discard
              </Button>
              <Button onClick={handleSaveSettings} disabled={!dirty || saving}>
                Save
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit access" : "Add access"}</DialogTitle>
            <DialogDescription>
              A domain lets every recruiter at that company in. Public email
              providers like gmail.com must be added one email at a time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="access-sponsor">Sponsor</Label>
              <Select
                value={form.sponsorId}
                onValueChange={(sponsorId) => setForm({ ...form, sponsorId })}
              >
                <SelectTrigger id="access-sponsor" className="w-full">
                  <SelectValue placeholder="Pick a sponsor" />
                </SelectTrigger>
                <SelectContent>
                  {sponsors.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {sponsors.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Add the company on the Sponsors page first.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="access-kind">Grant to</Label>
              <Select
                value={form.kind}
                onValueChange={(kind) =>
                  setForm({ ...form, kind: kind as FormState["kind"] })
                }
              >
                <SelectTrigger id="access-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="domain">
                    Every email on a domain
                  </SelectItem>
                  <SelectItem value="email">One email</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="access-value">
                {form.kind === "domain" ? "Domain" : "Email"}
              </Label>
              <Input
                id="access-value"
                placeholder={
                  form.kind === "domain"
                    ? "capitalone.com"
                    : "recruiter@capitalone.com"
                }
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="access-expires">Access ends after</Label>
              <Input
                id="access-expires"
                type="date"
                value={form.expires}
                min={localDate(new Date())}
                onChange={(e) => setForm({ ...form, expires: e.target.value })}
              />
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="access-onsite"
                checked={tierIncludesOnsite || form.onsiteInterviews}
                disabled={tierIncludesOnsite}
                onCheckedChange={(checked) =>
                  setForm({ ...form, onsiteInterviews: checked === true })
                }
              />
              <div className="space-y-0.5">
                <Label htmlFor="access-onsite" className="font-normal">
                  On-site interviews
                </Label>
                <p className="text-xs text-muted-foreground">
                  {tierIncludesOnsite
                    ? "Included with Title and Platinum."
                    : "A special offer: shows the on-site interviews interest filter and tells them in the welcome note."}
                </p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>
              {editing ? "Save changes" : "Add access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExistingAccountsDialog
        existing={existingAccounts}
        switchingUserId={switchingUserId}
        onMakeSponsor={handleMakeSponsor}
        onDismiss={dismissExistingAccounts}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove access for {deleting?.domain ?? deleting?.email}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Sponsors it let in lose the portal on their next click. Their
              accounts stay, so you can add access again later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
