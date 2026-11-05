import { useState } from "react";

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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import type {
  MealGroupOption,
  ScheduledNotification,
  ScheduledNotificationPayload,
} from "../types";
import {
  decodeNotificationTarget,
  defaultScheduledLocal,
  encodeNotificationTarget,
  getScheduledAtError,
  minimumScheduledLocal,
  normalizeNotificationUrlInput,
  TARGET_ALL,
  toLocalInputValue,
} from "../utils";

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: TARGET_ALL, label: "All users" },
  { value: "hacker", label: "Hackers" },
  { value: "admin", label: "Admins" },
  { value: "super_admin", label: "Super Admins" },
];

interface NotificationFormProps {
  notification: ScheduledNotification | null;
  mealGroups: MealGroupOption[];
  saving: boolean;
  onSubmit: (payload: ScheduledNotificationPayload) => Promise<boolean>;
  onCancel: () => void;
}

function NotificationForm({
  notification,
  mealGroups,
  saving,
  onSubmit,
  onCancel,
}: NotificationFormProps) {
  const [title, setTitle] = useState(notification?.title ?? "");
  const [body, setBody] = useState(notification?.body ?? "");
  const [url, setUrl] = useState(notification?.url ?? "");
  const [target, setTarget] = useState(() =>
    encodeNotificationTarget(notification),
  );
  const isMealGroupTarget =
    !!decodeNotificationTarget(target).target_meal_group;
  const [scheduledAt, setScheduledAt] = useState<string>(
    notification?.scheduled_at
      ? toLocalInputValue(notification.scheduled_at)
      : defaultScheduledLocal(),
  );
  const [minimumScheduledAt] = useState(() => minimumScheduledLocal());

  const urlValidation = normalizeNotificationUrlInput(url);
  const scheduledAtError = getScheduledAtError(scheduledAt);
  const canSubmit =
    !saving &&
    !!title.trim() &&
    !!body.trim() &&
    !urlValidation.error &&
    !scheduledAtError;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const scheduled = new Date(scheduledAt);
    if (Number.isNaN(scheduled.getTime())) return;

    const ok = await onSubmit({
      title: title.trim(),
      body: body.trim(),
      url: urlValidation.url,
      ...decodeNotificationTarget(target),
      scheduled_at: scheduled.toISOString(),
    });
    if (ok) {
      onCancel();
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="notif-title">Title</Label>
        <Input
          id="notif-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={100}
          placeholder="Applications close in 1 hour"
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="notif-body">Body</Label>
        <Textarea
          id="notif-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={300}
          rows={3}
          placeholder="Submit your application before midnight to be considered."
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="notif-url">Click-through URL (optional)</Label>
        <Input
          id="notif-url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="/app"
          aria-describedby="notif-url-error"
          aria-invalid={!!urlValidation.error}
        />
        {urlValidation.error && (
          <p
            id="notif-url-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {urlValidation.error}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="notif-target">Target audience</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger
              id="notif-target"
              aria-describedby={
                isMealGroupTarget ? "notif-target-hint" : undefined
              }
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
              {mealGroups.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Meal groups</SelectLabel>
                    {mealGroups.map((group) => (
                      <SelectItem
                        key={group.name}
                        value={encodeNotificationTarget({
                          target_role: "hacker",
                          target_meal_group: group.name,
                        })}
                      >
                        Group {group.name} ({group.count}{" "}
                        {group.count === 1 ? "hacker" : "hackers"})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </>
              )}
            </SelectContent>
          </Select>
          {isMealGroupTarget && (
            <p id="notif-target-hint" className="text-sm text-muted-foreground">
              Recipients are resolved at send time, and only people with push
              enabled are reached. Schedule after check-in closes so everyone
              has a group.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="notif-time">Scheduled time</Label>
          <Input
            id="notif-time"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            min={minimumScheduledAt}
            aria-describedby="notif-time-error"
            aria-invalid={!!scheduledAtError}
            required
          />
          {scheduledAtError && (
            <p
              id="notif-time-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {scheduledAtError}
            </p>
          )}
        </div>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={saving}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!canSubmit}
          loading={saving}
          className="cursor-pointer"
        >
          {notification ? "Save" : "Schedule"}
        </Button>
      </DialogFooter>
    </form>
  );
}

interface NotificationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notification: ScheduledNotification | null;
  mealGroups: MealGroupOption[];
  saving: boolean;
  onSubmit: (payload: ScheduledNotificationPayload) => Promise<boolean>;
}

export function NotificationFormDialog({
  open,
  onOpenChange,
  notification,
  mealGroups,
  saving,
  onSubmit,
}: NotificationFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {notification ? "Edit notification" : "Schedule notification"}
          </DialogTitle>
        </DialogHeader>
        {open && (
          <NotificationForm
            key={notification?.id ?? "new"}
            notification={notification}
            mealGroups={mealGroups}
            saving={saving}
            onSubmit={onSubmit}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
