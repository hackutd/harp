import {
  IconAlertTriangle,
  IconCalendarTime,
  IconClockPlus,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { SegmentedHighlight } from "@/components/SegmentedHighlight";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import type {
  GenerateScheduleNotificationsPayload,
  MealGroupOption,
  ScheduledNotification,
  ScheduledNotificationPayload,
} from "../types";
import { formatNotificationTarget } from "../utils";
import { GenerateFromScheduleDialog } from "./GenerateFromScheduleDialog";
import { NotificationFormDialog } from "./NotificationFormDialog";
import { PushBackDialog } from "./PushBackDialog";

type NotificationTab = "scheduled" | "failed" | "sent";

interface NotificationsTableProps {
  notifications: ScheduledNotification[];
  mealGroups: MealGroupOption[];
  saving: boolean;
  onCreate: (payload: ScheduledNotificationPayload) => Promise<boolean>;
  onUpdate: (
    id: string,
    payload: ScheduledNotificationPayload,
  ) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onDelay: (ids: string[], minutes: number) => Promise<boolean>;
  onGenerateFromSchedule: (
    payload: GenerateScheduleNotificationsPayload,
  ) => Promise<boolean>;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const SENT_PAGE_SIZE = 20;

const tableClasses =
  "border-collapse [&_th]:border-r [&_th]:border-border [&_td]:border-r [&_td]:border-border [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0";

export function NotificationsTable({
  notifications,
  mealGroups,
  saving,
  onCreate,
  onUpdate,
  onDelete,
  onDelay,
  onGenerateFromSchedule,
}: NotificationsTableProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledNotification | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<ScheduledNotification | null>(null);
  const [tab, setTab] = useState<NotificationTab>("scheduled");
  const [sentLimit, setSentLimit] = useState(SENT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pushBackOpen, setPushBackOpen] = useState(false);

  const { scheduled, failed, sent } = useMemo(() => {
    const scheduled: ScheduledNotification[] = [];
    const failed: ScheduledNotification[] = [];
    const sent: ScheduledNotification[] = [];
    for (const n of notifications) {
      // failed_at is terminal: the dispatcher gave up, so these are not still
      // pending. Left in "Scheduled" they would look like they are about to send.
      if (n.sent_at) sent.push(n);
      else if (n.failed_at) failed.push(n);
      else scheduled.push(n);
    }
    scheduled.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    failed.sort((a, b) => (b.failed_at ?? "").localeCompare(a.failed_at ?? ""));
    sent.sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
    return { scheduled, failed, sent };
  }, [notifications]);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (n: ScheduledNotification) => {
    setEditing(n);
    setFormOpen(true);
  };

  const visibleSent = sent.slice(0, sentLimit);

  // Derived from the live list so rows that sent or vanished since drop out.
  const selectedIds = scheduled
    .filter((n) => selected.has(n.id))
    .map((n) => n.id);
  const allSelected =
    scheduled.length > 0 && selectedIds.length === scheduled.length;

  const toggleSelected = (id: string, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Card className="flex h-full min-h-0 flex-col overflow-hidden">
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as NotificationTab)}
        className="flex min-h-0 flex-1 flex-col gap-3"
      >
        <CardHeader className="shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <TabsList className="relative h-9 gap-0 rounded-md border bg-toggle-track p-0.5">
                <SegmentedHighlight />
                <TabsTrigger
                  value="scheduled"
                  className="cursor-pointer rounded-sm font-light text-muted-foreground hover:text-foreground relative data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                >
                  Scheduled ({scheduled.length})
                </TabsTrigger>
                {failed.length > 0 && (
                  <TabsTrigger
                    value="failed"
                    className="cursor-pointer rounded-sm font-light text-red-600 relative data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                  >
                    <IconAlertTriangle className="mr-1 size-3.5" />
                    Failed ({failed.length})
                  </TabsTrigger>
                )}
                <TabsTrigger
                  value="sent"
                  className="cursor-pointer rounded-sm font-light text-muted-foreground hover:text-foreground relative data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                >
                  Sent ({sent.length})
                </TabsTrigger>
              </TabsList>
              <div className="h-5 w-px shrink-0 bg-border" />
              <CardDescription className="flex flex-wrap items-center gap-1.5 font-light">
                {tab === "scheduled" ? (
                  <span>
                    Push notifications delivered at their scheduled time
                  </span>
                ) : tab === "failed" ? (
                  <span>
                    Delivery was abandoned after repeated failures. Edit and
                    save one to queue it again.
                  </span>
                ) : (
                  <>
                    <span>
                      Showing {visibleSent.length} of {sent.length} sent
                    </span>
                    <Badge variant="green" className="text-xs font-light">
                      {sent.reduce((acc, n) => acc + n.recipient_count, 0)}{" "}
                      recipients
                    </Badge>
                  </>
                )}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {tab === "scheduled" && selectedIds.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPushBackOpen(true)}
                  disabled={saving}
                  className="cursor-pointer font-light"
                >
                  <IconClockPlus className="mr-1 size-4" />
                  Push back ({selectedIds.length})
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setGenerateOpen(true)}
                disabled={saving}
                className="cursor-pointer font-light"
              >
                <IconCalendarTime className="mr-1 size-4" />
                From schedule
              </Button>
              <Button
                size="sm"
                onClick={openCreate}
                disabled={saving}
                className="cursor-pointer"
              >
                <IconPlus className="mr-1 size-4" />
                Create
              </Button>
            </div>
          </div>
        </CardHeader>
        <hr className="border-border" />
        <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
          <TabsContent value="scheduled" className="h-full">
            <div className="relative h-full overflow-auto p-6 pt-0 pb-3">
              <Table className={tableClasses}>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allSelected}
                        disabled={scheduled.length === 0}
                        onCheckedChange={(checked) =>
                          setSelected(
                            new Set(
                              checked === true
                                ? scheduled.map((n) => n.id)
                                : [],
                            ),
                          )
                        }
                        aria-label="Select all scheduled notifications"
                        className="cursor-pointer"
                      />
                    </TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Scheduled</TableHead>
                    <TableHead className="w-32 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scheduled.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No scheduled notifications
                      </TableCell>
                    </TableRow>
                  ) : (
                    scheduled.map((n) => (
                      <TableRow
                        key={n.id}
                        data-state={selected.has(n.id) ? "selected" : undefined}
                        className="hover:bg-muted/50 [&>td]:py-3"
                      >
                        <TableCell>
                          <Checkbox
                            checked={selected.has(n.id)}
                            onCheckedChange={(checked) =>
                              toggleSelected(n.id, checked === true)
                            }
                            aria-label={`Select ${n.title}`}
                            className="cursor-pointer"
                          />
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <div>{n.title}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {n.body}
                          </div>
                        </TableCell>
                        <TableCell>{formatNotificationTarget(n)}</TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatDateTime(n.scheduled_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              onClick={() => openEdit(n)}
                              className="cursor-pointer text-muted-foreground"
                              aria-label="Edit"
                            >
                              <IconPencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              onClick={() => setDeleteTarget(n)}
                              className="cursor-pointer text-muted-foreground hover:text-red-500"
                              aria-label="Delete"
                            >
                              <IconTrash className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="failed" className="h-full">
            <div className="relative h-full overflow-auto p-6 pt-0 pb-3">
              <Table className={tableClasses}>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Scheduled</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="w-32 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {failed.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No failed notifications
                      </TableCell>
                    </TableRow>
                  ) : (
                    failed.map((n) => (
                      <TableRow
                        key={n.id}
                        className="hover:bg-muted/50 [&>td]:py-3"
                      >
                        <TableCell className="max-w-xs">
                          <div>{n.title}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {n.body}
                          </div>
                        </TableCell>
                        <TableCell>{formatNotificationTarget(n)}</TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatDateTime(n.scheduled_at)}
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <div
                            className="truncate text-xs text-red-600"
                            title={n.last_error ?? undefined}
                          >
                            {n.last_error ?? "Unknown error"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {n.attempts}{" "}
                            {n.attempts === 1 ? "attempt" : "attempts"}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              onClick={() => openEdit(n)}
                              className="cursor-pointer text-muted-foreground"
                              aria-label="Edit and retry"
                            >
                              <IconPencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              onClick={() => setDeleteTarget(n)}
                              className="cursor-pointer text-muted-foreground hover:text-red-500"
                              aria-label="Delete"
                            >
                              <IconTrash className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="sent" className="h-full">
            <div className="relative h-full overflow-auto p-6 pt-0 pb-3">
              <Table className={tableClasses}>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead className="w-32 text-right">
                      Recipients
                    </TableHead>
                    <TableHead className="w-32 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sent.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No notifications sent yet
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleSent.map((n) => (
                      <TableRow
                        key={n.id}
                        className="hover:bg-muted/50 [&>td]:py-3"
                      >
                        <TableCell className="max-w-xs">
                          <div>{n.title}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {n.body}
                          </div>
                        </TableCell>
                        <TableCell>{formatNotificationTarget(n)}</TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatDateTime(n.sent_at ?? n.scheduled_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant="green" className="font-light">
                            {n.recipient_count}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              onClick={() => setDeleteTarget(n)}
                              className="cursor-pointer text-muted-foreground hover:text-red-500"
                              aria-label="Delete"
                            >
                              <IconTrash className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              {sent.length > sentLimit && (
                <div className="flex justify-center py-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="cursor-pointer font-light"
                    onClick={() =>
                      setSentLimit((prev) => prev + SENT_PAGE_SIZE)
                    }
                  >
                    Show more ({sent.length - sentLimit} remaining)
                  </Button>
                </div>
              )}
            </div>
          </TabsContent>
        </CardContent>
      </Tabs>

      <GenerateFromScheduleDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        saving={saving}
        onGenerate={onGenerateFromSchedule}
      />

      <PushBackDialog
        open={pushBackOpen}
        onOpenChange={setPushBackOpen}
        count={selectedIds.length}
        saving={saving}
        onSubmit={async (minutes) => {
          const ok = await onDelay(selectedIds, minutes);
          if (ok) setSelected(new Set());
          return ok;
        }}
      />

      <NotificationFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        notification={editing}
        mealGroups={mealGroups}
        saving={saving}
        onSubmit={async (payload) => {
          if (editing) {
            return onUpdate(editing.id, payload);
          }
          return onCreate(payload);
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete notification?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &ldquo;{deleteTarget?.title}&rdquo;.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-destructive text-white hover:bg-destructive/90"
              disabled={saving}
              onClick={async () => {
                if (deleteTarget && !saving) {
                  await onDelete(deleteTarget.id);
                }
                setDeleteTarget(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
