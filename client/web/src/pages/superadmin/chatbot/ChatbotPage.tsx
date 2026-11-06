import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/shared/lib/utils";

import { BlocksCard } from "./components/BlocksCard";
import { HackerpackCard } from "./components/HackerpackCard";
import { StartersCard } from "./components/StartersCard";
import { useChatbotStore } from "./store";
import type { ChatFact, ChatFactPayload } from "./types";
import {
  assistantStatus,
  MAX_FACT_LENGTH,
  MAX_REQUESTS_PER_HOUR,
} from "./utils";

interface FormState {
  text: string;
  display_order: string;
}

const EMPTY_FORM: FormState = { text: "", display_order: "0" };

// Keyed on the saved budget by the page, so the input starts from it again
// whenever it loads or changes.
function AssistantCard({
  enabled,
  requestsPerHour,
}: {
  enabled: boolean;
  requestsPerHour: number;
}) {
  const configured = useChatbotStore((s) => s.configured);
  const savingLimit = useChatbotStore((s) => s.savingLimit);
  const saveSettings = useChatbotStore((s) => s.saveSettings);
  const [value, setValue] = useState(String(requestsPerHour));

  const parsed = Number(value);
  const valid =
    value.trim() !== "" &&
    Number.isInteger(parsed) &&
    parsed >= 0 &&
    parsed <= MAX_REQUESTS_PER_HOUR;
  const dirty = parsed !== requestsPerHour;

  const handleSave = async () => {
    if (!valid) {
      toast.error(`Enter a whole number from 0 to ${MAX_REQUESTS_PER_HOUR}`);
      return;
    }
    if (await saveSettings({ requests_per_hour: parsed })) {
      toast.success(
        parsed === 0 ? "Assistant turned off" : "Rate limit updated",
      );
    }
  };

  const handleToggle = async (on: boolean) => {
    if (await saveSettings({ enabled: on })) {
      toast.success(on ? "Assistant turned on" : "Assistant turned off");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Assistant</CardTitle>
        <CardDescription>
          Turn Poyo off to hide the chat from everyone right away; the limit
          below is kept for when you turn it back on. Every question is a paid
          model call, so keep the hourly limit low.
        </CardDescription>
        <CardAction>
          <div className="flex items-center gap-2">
            <Label htmlFor="chatbot-enabled" className="text-sm">
              {enabled ? "On" : "Off"}
            </Label>
            <Switch
              id="chatbot-enabled"
              checked={enabled}
              onCheckedChange={(on) => void handleToggle(on)}
              disabled={savingLimit}
            />
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
          className="flex items-end gap-2"
        >
          <div className="space-y-1.5">
            <Label htmlFor="chatbot-requests-per-hour">
              Questions per hour
            </Label>
            <Input
              id="chatbot-requests-per-hour"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_REQUESTS_PER_HOUR}
              step={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-32"
            />
          </div>
          <Button type="submit" disabled={!dirty || savingLimit}>
            Save
          </Button>
        </form>
        <p
          className={cn(
            "text-sm",
            configured && enabled && requestsPerHour > 0
              ? "text-muted-foreground"
              : "text-amber-600 dark:text-amber-400",
          )}
        >
          {assistantStatus(enabled, requestsPerHour, configured)}
        </p>
        <p className="text-xs text-muted-foreground">
          Changes reach every server within about 10 seconds. The count resets
          an hour after each person&apos;s first question.
        </p>
      </CardContent>
    </Card>
  );
}

export default function ChatbotPage() {
  const facts = useChatbotStore((s) => s.facts);
  const enabled = useChatbotStore((s) => s.enabled);
  const requestsPerHour = useChatbotStore((s) => s.requestsPerHour);
  const loading = useChatbotStore((s) => s.loading);
  const saving = useChatbotStore((s) => s.saving);
  const fetch = useChatbotStore((s) => s.fetch);
  const createFact = useChatbotStore((s) => s.createFact);
  const updateFact = useChatbotStore((s) => s.updateFact);
  const deleteFact = useChatbotStore((s) => s.deleteFact);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingID, setEditingID] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  useEffect(() => {
    const controller = new AbortController();
    fetch(controller.signal);
    return () => controller.abort();
  }, [fetch]);

  const isEditing = editingID !== null;

  const handleStartCreate = () => {
    setEditingID(null);
    // New facts go to the end of the list by default.
    const nextOrder = facts.reduce(
      (max, f) => Math.max(max, f.display_order + 1),
      0,
    );
    setForm({ text: "", display_order: String(nextOrder) });
    setDialogOpen(true);
  };

  const handleStartEdit = (fact: ChatFact) => {
    setEditingID(fact.id);
    setForm({ text: fact.text, display_order: String(fact.display_order) });
    setDialogOpen(true);
  };

  // Form state is reset when the dialog next opens, not here, so the fields
  // don't visibly blank out during the close animation.
  const handleCancel = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async () => {
    const text = form.text.trim();
    if (!text) {
      toast.error("Write the fact first");
      return;
    }
    if (text.length > MAX_FACT_LENGTH) {
      toast.error(`Facts can be up to ${MAX_FACT_LENGTH} characters`);
      return;
    }
    const payload: ChatFactPayload = {
      text,
      display_order: Math.max(0, Math.trunc(Number(form.display_order)) || 0),
    };
    if (isEditing && editingID) {
      if (await updateFact(editingID, payload)) {
        toast.success("Fact updated");
        handleCancel();
      }
    } else if (await createFact(payload)) {
      toast.success("Fact added");
      handleCancel();
    }
  };

  const handleDelete = async (fact: ChatFact) => {
    if (await deleteFact(fact.id)) {
      toast.success("Fact deleted");
    }
  };

  if (loading && requestsPerHour === null) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  // AdminLayout pins the shell to the viewport and hides its overflow, so the
  // page scrolls itself (like FormsPage). The facts list scrolls on its own
  // too, so a long knowledge base doesn't push the cards below out of reach.
  return (
    <div className="grid min-h-0 flex-1 content-start items-start gap-4 overflow-y-auto pb-1 *:min-w-0 lg:grid-cols-2">
      {requestsPerHour !== null && enabled !== null && (
        <AssistantCard
          key={requestsPerHour}
          enabled={enabled}
          requestsPerHour={requestsPerHour}
        />
      )}

      <HackerpackCard />

      <Card>
        <CardHeader>
          <CardTitle>Extra facts</CardTitle>
          <CardDescription>
            Corrections and anything the hackerpack doesn&apos;t cover, one full
            sentence each, like &ldquo;RSVPs close October 20 at 11:59 PM
            CT.&rdquo; When a fact disagrees with the hackerpack, the fact wins.
          </CardDescription>
          <CardAction>
            <Button size="sm" onClick={handleStartCreate} disabled={saving}>
              <IconPlus className="size-4" />
              Add fact
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {facts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No extra facts. The assistant answers from the hackerpack alone.
            </p>
          ) : (
            <ul className="max-h-[60svh] divide-y overflow-y-auto overscroll-contain rounded-md border">
              {facts.map((fact) => (
                <li
                  key={fact.id}
                  className="flex items-start gap-3 px-3 py-2.5"
                >
                  <p className="min-w-0 flex-1 py-1.5 text-sm break-words whitespace-pre-wrap">
                    {fact.text}
                  </p>
                  <span className="py-1.5 text-xs text-muted-foreground">
                    #{fact.display_order}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Edit fact"
                    onClick={() => handleStartEdit(fact)}
                    disabled={saving}
                  >
                    <IconPencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete fact"
                    onClick={() => handleDelete(fact)}
                    disabled={saving}
                  >
                    <IconTrash className="size-4 text-destructive" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <StartersCard />
      <BlocksCard />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{isEditing ? "Edit fact" : "Add a fact"}</DialogTitle>
            <DialogDescription>
              The assistant uses this the next time someone asks a question.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <div className="space-y-1.5">
              <Label htmlFor="chatbot-fact-text">Fact</Label>
              <Textarea
                id="chatbot-fact-text"
                placeholder="RSVPs close October 20 at 11:59 PM CT."
                value={form.text}
                maxLength={MAX_FACT_LENGTH}
                onChange={(e) =>
                  setForm((f) => ({ ...f, text: e.target.value }))
                }
                rows={4}
              />
              <p className="text-right text-xs text-muted-foreground tabular-nums">
                {form.text.length}/{MAX_FACT_LENGTH}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chatbot-fact-order">Order</Label>
              <Input
                id="chatbot-fact-order"
                type="number"
                min={0}
                value={form.display_order}
                onChange={(e) =>
                  setForm((f) => ({ ...f, display_order: e.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={handleCancel}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>
              {!isEditing && <IconPlus className="size-4" />}
              {isEditing ? "Save changes" : "Add fact"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
