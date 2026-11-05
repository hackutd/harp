import type { ReactNode } from "react";

import { messageThread, type PrintJob } from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";

interface PrintMessagesProps {
  job: PrintJob;
  className?: string;
  /** Goes under the bubbles: the reply box, when the team can answer. */
  children?: ReactNode;
}

/**
 * The desk's message and the team's reply as a chat, the team on the right.
 * Nothing when neither has said anything and there's no reply box.
 */
export function PrintMessages({
  job,
  className,
  children,
}: PrintMessagesProps) {
  const thread = messageThread(job);
  if (thread.length === 0 && !children) return null;
  return (
    <section className={cn("rounded-lg border border-ink/10 p-3", className)}>
      <h3 className="text-xs font-medium text-ink/55">Messages</h3>
      {thread.length > 0 && (
        <ul className="mt-3 space-y-3">
          {thread.map((m) => {
            const mine = m.from === "team";
            return (
              <li
                key={m.from}
                className={cn(
                  "flex flex-col gap-1",
                  mine ? "items-end" : "items-start",
                )}
              >
                <span className="px-1 text-xs font-light text-ink/55">
                  {mine ? "Your team" : "Print desk"}
                </span>
                <p
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm font-light break-words whitespace-pre-line",
                    mine
                      ? "rounded-br-sm bg-tide text-white"
                      : "rounded-bl-sm border border-ink/15 text-ink/85",
                  )}
                >
                  {m.text}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {children && <div className="mt-3">{children}</div>}
    </section>
  );
}
