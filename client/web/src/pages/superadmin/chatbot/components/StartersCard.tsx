import { IconLock, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { SCHEDULE_QUESTION } from "@/shared/lib/chat";

import { useChatbotStore } from "../store";
import type { ChatStarter } from "../types";
import {
  MAX_STARTER_ANSWER_LENGTH,
  MAX_STARTER_QUESTION_LENGTH,
  MAX_STARTERS,
} from "../utils";

interface FormState {
  question: string;
  answer: string;
  display_order: string;
}

const EMPTY_FORM: FormState = { question: "", answer: "", display_order: "0" };

/**
 * The questions offered when the hacker chat opens. The schedule one is
 * built in; the rest are written here with a fixed answer, so clicking one
 * never calls the model or spends the hourly budget.
 */
export function StartersCard() {
  const starters = useChatbotStore((s) => s.starters);
  const saving = useChatbotStore((s) => s.saving);
  const createStarter = useChatbotStore((s) => s.createStarter);
  const updateStarter = useChatbotStore((s) => s.updateStarter);
  const deleteStarter = useChatbotStore((s) => s.deleteStarter);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingID, setEditingID] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const isEditing = editingID !== null;
  const full = starters.length >= MAX_STARTERS;

  const handleStartCreate = () => {
    setEditingID(null);
    const nextOrder = starters.reduce(
      (max, s) => Math.max(max, s.display_order + 1),
      0,
    );
    setForm({ ...EMPTY_FORM, display_order: String(nextOrder) });
    setDialogOpen(true);
  };

  const handleStartEdit = (starter: ChatStarter) => {
    setEditingID(starter.id);
    setForm({
      question: starter.question,
      answer: starter.answer,
      display_order: String(starter.display_order),
    });
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    const question = form.question.trim();
    const answer = form.answer.trim();
    if (!question || !answer) {
      toast.error("Write both the question and its answer");
      return;
    }
    const payload = {
      question,
      answer,
      display_order: Math.max(0, Math.trunc(Number(form.display_order)) || 0),
    };
    const saved =
      isEditing && editingID
        ? await updateStarter(editingID, payload)
        : await createStarter(payload);
    if (saved) {
      toast.success(isEditing ? "Starter updated" : "Starter added");
      setDialogOpen(false);
    }
  };

  const handleDelete = async (starter: ChatStarter) => {
    if (await deleteStarter(starter.id)) toast.success("Starter deleted");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Starter questions</CardTitle>
        <CardDescription>
          The buttons hackers see when they open the chat. Each shows the answer
          you write here, so it never calls the model or uses up their questions
          for the hour. Pick things people ask over and over.
        </CardDescription>
        <CardAction>
          <Button
            size="sm"
            onClick={handleStartCreate}
            disabled={saving || full}
            title={full ? `At most ${MAX_STARTERS} starters` : undefined}
          >
            <IconPlus className="size-4" />
            Add starter
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-md border">
          <li className="flex items-start gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1 py-1.5">
              <p className="text-sm">{SCHEDULE_QUESTION}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Built in: answered from the schedule with what&apos;s on now and
                what starts next.
              </p>
            </div>
            <IconLock
              className="mt-2 size-4 text-muted-foreground"
              aria-label="Built in"
            />
          </li>
          {starters.map((starter) => (
            <li key={starter.id} className="flex items-start gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 py-1.5">
                <p className="text-sm break-words">{starter.question}</p>
                <p className="mt-0.5 line-clamp-3 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                  {starter.answer}
                </p>
              </div>
              <span className="py-1.5 text-xs text-muted-foreground">
                #{starter.display_order}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Edit starter"
                onClick={() => handleStartEdit(starter)}
                disabled={saving}
              >
                <IconPencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete starter"
                onClick={() => handleDelete(starter)}
                disabled={saving}
              >
                <IconTrash className="size-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Up to {MAX_STARTERS} besides the schedule one.
        </p>
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {isEditing ? "Edit starter" : "Add a starter question"}
            </DialogTitle>
            <DialogDescription>
              Hackers see the question as a button and get this answer back,
              word for word.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <div className="space-y-1.5">
              <Label htmlFor="chatbot-starter-question">Question</Label>
              <Input
                id="chatbot-starter-question"
                placeholder="Where do I park?"
                value={form.question}
                maxLength={MAX_STARTER_QUESTION_LENGTH}
                onChange={(e) =>
                  setForm((f) => ({ ...f, question: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chatbot-starter-order">Order</Label>
              <Input
                id="chatbot-starter-order"
                type="number"
                min={0}
                value={form.display_order}
                onChange={(e) =>
                  setForm((f) => ({ ...f, display_order: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="chatbot-starter-answer">Answer</Label>
            <Textarea
              id="chatbot-starter-answer"
              placeholder="Parking is free in Lot J all weekend. Show your QR code at the gate."
              value={form.answer}
              maxLength={MAX_STARTER_ANSWER_LENGTH}
              onChange={(e) =>
                setForm((f) => ({ ...f, answer: e.target.value }))
              }
              rows={5}
            />
            <p className="text-right text-xs text-muted-foreground tabular-nums">
              {form.answer.length}/{MAX_STARTER_ANSWER_LENGTH}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>
              {!isEditing && <IconPlus className="size-4" />}
              {isEditing ? "Save changes" : "Add starter"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
