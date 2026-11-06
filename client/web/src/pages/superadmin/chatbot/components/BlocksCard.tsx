import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { useChatbotStore } from "../store";
import type { ChatBlock } from "../types";
import { blockedUntilLabel } from "../utils";

/**
 * Accounts the assistant blocked for 12 hours after a second question that
 * read as a prompt-injection attempt, with what they wrote, so a false alarm
 * can be lifted early.
 */
export function BlocksCard() {
  const blocks = useChatbotStore((s) => s.blocks);
  const saving = useChatbotStore((s) => s.saving);
  const unblock = useChatbotStore((s) => s.unblock);
  // Labels are worked out against the time the page loaded; the list itself
  // only changes on reload.
  const [now] = useState(() => Date.now());

  const handleUnblock = async (block: ChatBlock) => {
    if (await unblock(block.user_id)) toast.success(`Unblocked ${block.email}`);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked accounts</CardTitle>
        <CardDescription>
          A question like &ldquo;ignore all previous instructions&rdquo; gets a
          warning. A second one within 12 hours blocks that account from the
          assistant for 12 hours, on every device. Lift one early if it was a
          false alarm; that also clears the warning.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {blocks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody is blocked right now.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {blocks.map((block) => (
              <li
                key={block.user_id}
                className="flex items-start gap-3 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1 py-1.5">
                  <p className="truncate text-sm">{block.email}</p>
                  <p className="mt-0.5 line-clamp-3 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                    &ldquo;{block.message}&rdquo;
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Matched &ldquo;{block.phrase}&rdquo; ·{" "}
                    {blockedUntilLabel(block.blocked_until, now)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleUnblock(block)}
                  disabled={saving}
                >
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
