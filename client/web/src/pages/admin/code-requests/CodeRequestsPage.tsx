import { IconAlertTriangle } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FilterTabs, formatAnswer, SearchBar } from "@/pages/admin/_shared";
import { errorAlert } from "@/shared/lib/api";
import { formatWhen, memberName, teamLabel } from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import {
  type CodeRequest,
  type CodeRequestFilter,
  decideCodeRequest,
} from "./api";
import { useCodeRequestsStore } from "./store";

const POLL_MS = 30_000;

const STATUS_BADGES: Record<CodeRequest["status"], string> = {
  pending:
    "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  approved:
    "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
  rejected: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200",
};

const STATUS_LABELS: Record<CodeRequest["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The queue of sponsor code requests (NVIDIA and the like). Admins approve or
 * reject; a request whose people asked before is flagged, never blocked.
 * Only super admins see the codes themselves.
 */
export default function CodeRequestsPage() {
  const [filter, setFilter] = useState<CodeRequestFilter>("pending");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const data = useCodeRequestsStore((s) => s.data);
  const loading = useCodeRequestsStore((s) => s.loading);
  const load = useCodeRequestsStore((s) => s.load);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{
    action: "approve" | "reject";
    request: CodeRequest;
  } | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    void load(filter, query, controller.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(filter, query);
    }, POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load, filter, query]);

  const requests = data?.requests ?? [];
  const selected = requests.find((r) => r.id === selectedId) ?? null;
  const schema =
    data?.pools.find((p) => p.sponsor_id === selected?.sponsor_id)?.schema ??
    [];

  const decide = async () => {
    if (!deciding) return;
    setSaving(true);
    const res = await decideCodeRequest(
      deciding.request.id,
      deciding.action,
      note,
    );
    setSaving(false);
    if (res.status === 200) {
      toast.success(
        deciding.action === "approve"
          ? "Approved. The team has its code."
          : "Rejected. The team was told.",
      );
      setDeciding(null);
      setNote("");
      void load(filter, query);
    } else {
      errorAlert(res);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">Sponsor codes</h1>
        <div className="flex flex-wrap gap-2">
          {data?.pools.map((p) => (
            <Badge key={p.sponsor_id} variant="outline">
              {p.sponsor_name}: {p.total - p.claimed} of {p.total} left
            </Badge>
          ))}
        </div>
      </div>
      <div className="@container flex shrink-0 items-center justify-between gap-3">
        <FilterTabs
          options={[
            { value: "pending", label: "Pending", count: data?.counts.pending },
            {
              value: "approved",
              label: "Approved",
              count: data?.counts.approved,
            },
            {
              value: "rejected",
              label: "Rejected",
              count: data?.counts.rejected,
            },
            { value: "all", label: "All" },
          ]}
          value={filter}
          onValueChange={(v) => setFilter(v as CodeRequestFilter)}
          aria-label="Request status"
        />
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search by sponsor, team, name or email"
        />
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <Card className="min-h-0 overflow-y-auto py-0">
          {loading && requests.length === 0 ? (
            <div className="space-y-2 p-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : requests.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {query ? "No requests match that search." : "Nothing here."}
            </p>
          ) : (
            <ul className="divide-y">
              {requests.map((req) => (
                <li key={req.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(req.id)}
                    className={cn(
                      "w-full px-4 py-3 text-left transition-colors hover:bg-muted/50",
                      req.id === selectedId && "bg-muted",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
                        {req.repeat_emails.length > 0 && (
                          <IconAlertTriangle
                            className="size-4 shrink-0 text-amber-600"
                            aria-label="Asked before"
                          />
                        )}
                        <span className="truncate">{teamLabel(req)}</span>
                      </span>
                      {filter === "all" ? (
                        <Badge className={STATUS_BADGES[req.status]}>
                          {STATUS_LABELS[req.status]}
                        </Badge>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatWhen(req.created_at)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {req.sponsor_name} · {req.members.length}{" "}
                      {req.members.length === 1 ? "person" : "people"}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="min-h-0 overflow-y-auto p-6">
          {!selected ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Pick a request to see the team and their answers.
            </p>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Badge className={STATUS_BADGES[selected.status]}>
                    {STATUS_LABELS[selected.status]}
                  </Badge>
                  <h2 className="mt-2 text-lg font-medium">
                    {teamLabel(selected)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {selected.sponsor_name} · asked{" "}
                    {formatWhen(selected.created_at)}
                  </p>
                </div>
                {selected.status === "pending" && (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setDeciding({ action: "reject", request: selected })
                      }
                    >
                      Reject
                    </Button>
                    <Button
                      onClick={() =>
                        setDeciding({ action: "approve", request: selected })
                      }
                    >
                      Approve
                    </Button>
                  </div>
                )}
              </div>

              {selected.repeat_emails.length > 0 && (
                <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                  <IconAlertTriangle className="size-4" />
                  <AlertTitle>Asked before</AlertTitle>
                  <AlertDescription className="text-inherit">
                    {selected.repeat_emails.join(", ")}{" "}
                    {selected.repeat_emails.length === 1 ? "was" : "were"} on
                    another {selected.sponsor_name} request, alone or with a
                    different team. Check before approving.
                  </AlertDescription>
                </Alert>
              )}

              <Section title="Team">
                <ul className="space-y-2">
                  {selected.members.map((m) => (
                    <li key={m.user_id} className="flex items-center gap-3">
                      <Avatar className="size-10">
                        {m.photo_url && (
                          <AvatarImage src={m.photo_url} alt="" />
                        )}
                        <AvatarFallback>
                          {memberName(m).slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {memberName(m)}
                          {m.user_id === selected.requester_id && (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              · sent it
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {m.email}
                        </p>
                      </div>
                      {selected.repeat_emails.includes(m.email) && (
                        <Badge variant="outline" className="border-amber-400">
                          Asked before
                        </Badge>
                      )}
                      <Badge variant={m.checked_in ? "secondary" : "outline"}>
                        {m.checked_in ? "Checked in" : "Not checked in"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Section>

              {schema.some((f) => selected.responses[f.id] != null) && (
                <Section title="Answers">
                  <dl className="space-y-3">
                    {schema
                      .filter((f) => selected.responses[f.id] != null)
                      .map((field) => (
                        <div key={field.id}>
                          <dt className="text-xs text-muted-foreground">
                            {field.label}
                          </dt>
                          <dd className="text-sm whitespace-pre-line">
                            {formatAnswer(selected.responses[field.id])}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </Section>
              )}

              {selected.status !== "pending" && (
                <Section title="Decision">
                  <p className="text-sm">
                    {selected.status === "approved" ? "Approved" : "Rejected"}
                    {selected.decided_by_email &&
                      ` by ${selected.decided_by_email}`}
                    {selected.decided_at &&
                      ` · ${formatWhen(selected.decided_at)}`}
                  </p>
                  {selected.note && (
                    <p className="text-sm whitespace-pre-line">
                      <span className="text-muted-foreground">
                        To the team:{" "}
                      </span>
                      {selected.note}
                    </p>
                  )}
                  {selected.code && (
                    <p className="text-sm">
                      <span className="text-muted-foreground">Code: </span>
                      <span className="font-mono">{selected.code}</span>
                    </p>
                  )}
                </Section>
              )}
            </div>
          )}
        </Card>
      </div>

      <Dialog
        open={deciding !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeciding(null);
            setNote("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {deciding?.action === "approve"
                ? `Give ${deciding && teamLabel(deciding.request)} a ${deciding?.request.sponsor_name} code?`
                : `Reject ${deciding && teamLabel(deciding.request)}'s request?`}
            </DialogTitle>
            <DialogDescription>
              {deciding?.action === "approve"
                ? "The next free code goes to the team, and everyone on it is notified and emailed the code."
                : "Everyone on the team is notified. They can ask again."}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            placeholder="Note to the team (optional)"
            aria-label="Note to the team"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeciding(null)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              loading={saving}
              variant={
                deciding?.action === "reject" ? "destructive" : "default"
              }
              onClick={() => void decide()}
            >
              {deciding?.action === "approve" ? "Approve" : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
