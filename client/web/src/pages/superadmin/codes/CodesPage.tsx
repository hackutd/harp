import { IconPlus, IconUpload } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FormSchemaTab } from "@/pages/admin/_shared";
import type { Sponsor } from "@/pages/admin/sponsors/types";
import { createSchemaStore } from "@/pages/superadmin/application/createSchemaStore";
import { errorAlert } from "@/shared/lib/api";

import {
  type CodePool,
  type CodePoolPayload,
  createCodePool,
  deleteCodePool,
  fetchPoolSchema,
  importCodes,
  savePoolSchema,
  updateCodePool,
} from "./api";
import { CodesOpenSetting } from "./CodesOpenSetting";
import { parseCodes } from "./parseCodes";
import { useCodesAdminStore } from "./store";

const EMPTY_POOL: CodePoolPayload = {
  sponsor_id: "",
  per_team: false,
  needs_approval: false,
  title: "",
  description: "",
  link_url: "",
};

/** Create or edit how a sponsor's codes are given out. */
function PoolDialog({
  pool,
  sponsors,
  onClose,
  onSaved,
}: {
  /** null to create; a pool to edit. */
  pool: CodePool | null;
  sponsors: Sponsor[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<CodePoolPayload>(pool ?? EMPTY_POOL);
  const [saving, setSaving] = useState(false);
  // A handed-out code belongs to a hacker or a team; switching would hide it.
  const ownerFixed = !!pool && pool.claimed > 0;
  const set = (patch: Partial<CodePoolPayload>) =>
    setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    const res = pool ? await updateCodePool(form) : await createCodePool(form);
    setSaving(false);
    if (res.status === 200 || res.status === 201) {
      toast.success(pool ? "Pool saved" : "Pool created. Add its codes next.");
      onSaved();
    } else {
      errorAlert(res);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {pool ? `${pool.sponsor_name} codes` : "New code pool"}
          </DialogTitle>
          <DialogDescription>
            Hackers see a card for it on their dashboard once they&apos;re
            checked in.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!pool && (
            <div className="space-y-1.5">
              <Label>Sponsor</Label>
              <Select
                value={form.sponsor_id}
                onValueChange={(v) => set({ sponsor_id: v })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pick a sponsor" />
                </SelectTrigger>
                <SelectContent>
                  {sponsors.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                      {s.hidden ? " (hidden)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Missing one? Add it on the Sponsors page; a hidden sponsor stays
                off the public site.
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pool-title">Card title</Label>
            <Input
              id="pool-title"
              value={form.title}
              maxLength={120}
              placeholder="1 month of Lovable Pro"
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pool-description">What the code gets them</Label>
            <Textarea
              id="pool-description"
              value={form.description}
              maxLength={1000}
              onChange={(e) => set({ description: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pool-link">Where to redeem it</Label>
            <Input
              id="pool-link"
              type="url"
              value={form.link_url}
              placeholder="https://"
              onChange={(e) => set({ link_url: e.target.value })}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pool-team">One per team</Label>
              <p className="text-xs text-muted-foreground">
                {ownerFixed
                  ? "Locked: codes have been handed out."
                  : "Off gives every hacker their own."}
              </p>
            </div>
            <Switch
              id="pool-team"
              checked={form.per_team}
              disabled={ownerFixed}
              onCheckedChange={(v) => set({ per_team: v })}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pool-approval">Needs approval</Label>
              <p className="text-xs text-muted-foreground">
                Hackers fill in a form and organizers approve. Off hands codes
                out at once, first come first served.
              </p>
            </div>
            <Switch
              id="pool-approval"
              checked={form.needs_approval}
              onCheckedChange={(v) => set({ needs_approval: v })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            loading={saving}
            disabled={!form.sponsor_id}
            onClick={() => void save()}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Paste codes or upload a CSV of them. */
function AddCodesDialog({
  pool,
  onClose,
  onAdded,
}: {
  pool: CodePool;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const codes = useMemo(() => parseCodes(text), [text]);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setText(await file.text());
  };

  const save = async () => {
    setSaving(true);
    const res = await importCodes(pool.sponsor_id, codes);
    setSaving(false);
    if (res.status === 200 && res.data) {
      toast.success(
        `Added ${res.data.added.toLocaleString()}, skipped ${res.data.skipped.toLocaleString()}`,
      );
      onAdded();
    } else {
      errorAlert(res);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add {pool.sponsor_name} codes</DialogTitle>
          <DialogDescription>
            One code per line, or a CSV whose first column is the code. A
            &quot;code&quot; header, blank lines and codes already in the pool
            are skipped.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste codes here"
          aria-label="Codes"
          className="h-48 font-mono text-xs"
        />
        <div className="flex items-center justify-between gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="hidden"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()}>
            <IconUpload className="size-4" />
            Upload CSV
          </Button>
          <span className="text-sm text-muted-foreground">
            {codes.length.toLocaleString()} codes
          </span>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            loading={saving}
            disabled={codes.length === 0}
            onClick={() => void save()}
          >
            Add codes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The request form for a pool that needs approval. */
function FormDialog({
  pool,
  onClose,
}: {
  pool: CodePool;
  onClose: () => void;
}) {
  const store = useMemo(
    () =>
      createSchemaStore({
        fetchSchema: fetchPoolSchema(pool.sponsor_id),
        saveSchema: savePoolSchema(pool.sponsor_id),
        savedMessage: `${pool.sponsor_name} request form saved`,
      }),
    [pool.sponsor_id, pool.sponsor_name],
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[85vh] flex-col sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{pool.sponsor_name} request form</DialogTitle>
          <DialogDescription>
            What hackers answer to ask for a code. Organizers see the answers on
            the Sponsor codes page.
          </DialogDescription>
        </DialogHeader>
        <FormSchemaTab
          store={store}
          editorDescription="Questions on the code request form."
          saveTitle={`Save the ${pool.sponsor_name} request form?`}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Super admins only: each sponsor's code pool, how it hands codes out, and
 * how many are left. Admins review requests on the Sponsor codes page but
 * never see the codes.
 */
export default function CodesPage() {
  const pools = useCodesAdminStore((s) => s.pools);
  const sponsors = useCodesAdminStore((s) => s.sponsors);
  const loading = useCodesAdminStore((s) => s.loading);
  const load = useCodesAdminStore((s) => s.load);
  const [editing, setEditing] = useState<CodePool | "new" | null>(null);
  const [adding, setAdding] = useState<CodePool | null>(null);
  const [formFor, setFormFor] = useState<CodePool | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const remove = async (pool: CodePool) => {
    const res = await deleteCodePool(pool.sponsor_id);
    if (res.status === 204) {
      toast.success("Pool deleted");
      void load();
    } else {
      errorAlert(res);
    }
  };

  const withPool = new Set(pools.map((p) => p.sponsor_id));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">Codes</h1>
        <Button onClick={() => setEditing("new")}>
          <IconPlus className="size-4" />
          New pool
        </Button>
      </div>

      <CodesOpenSetting />

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : pools.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            No code pools yet. Make one for a sponsor, then add its codes.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pools.map((pool) => {
            const left = pool.total - pool.claimed;
            return (
              <Card key={pool.sponsor_id} className="py-0">
                <CardContent className="space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-medium">{pool.sponsor_name}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {pool.title || "No card title"}
                      </p>
                    </div>
                    {pool.logo_url && (
                      <img
                        src={pool.logo_url}
                        alt=""
                        className="h-8 max-w-24 object-contain"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">
                      {pool.per_team ? "One per team" : "One per hacker"}
                    </Badge>
                    <Badge variant="secondary">
                      {pool.needs_approval ? "Needs approval" : "Instant"}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span>
                        {pool.claimed.toLocaleString()} of{" "}
                        {pool.total.toLocaleString()} handed out
                      </span>
                      <span className="text-muted-foreground">
                        {left.toLocaleString()} left
                      </span>
                    </div>
                    <Progress
                      value={pool.total ? (pool.claimed / pool.total) * 100 : 0}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setAdding(pool)}>
                      Add codes
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(pool)}
                    >
                      Edit
                    </Button>
                    {pool.needs_approval && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setFormFor(pool)}
                      >
                        Request form
                        {pool.request_schema.length === 0 && " (empty)"}
                      </Button>
                    )}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pool.claimed > 0}
                          title={
                            pool.claimed > 0
                              ? "Codes have been handed out"
                              : undefined
                          }
                        >
                          Delete
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            Delete the {pool.sponsor_name} pool?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            Its {pool.total.toLocaleString()} codes and any
                            requests go with it.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => void remove(pool)}>
                            Delete
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <PoolDialog
          pool={editing === "new" ? null : editing}
          sponsors={sponsors.filter((s) => !withPool.has(s.id))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {adding && (
        <AddCodesDialog
          pool={adding}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            void load();
          }}
        />
      )}
      {formFor && (
        <FormDialog pool={formFor} onClose={() => setFormFor(null)} />
      )}
    </div>
  );
}
