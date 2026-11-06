import { IconArrowUp, IconMessagePlus, IconX } from "@tabler/icons-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { prefersReducedMotion } from "../poyo";
import { SCHEDULE_QUESTION } from "../schedule";
import { MAX_MESSAGE_LENGTH, useChatStore } from "../store";
import { formatResetTime, isChatLocked, quotaLabel } from "../utils";
import { IdlePoyo, PoyoFigure } from "./Poyo";

const STARTER_BUTTON =
  "min-h-11 rounded-full border border-ink/15 px-4 py-2 text-left text-sm font-light text-ink/85 transition-colors hover:bg-surface-2 hover:text-ink active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 md:min-h-9 md:px-3.5 md:text-[13px]";

// Show the character count only once it starts to matter.
const COUNTER_THRESHOLD = MAX_MESSAGE_LENGTH - 200;

// setTimeout overflows past ~24.8 days; nothing here waits that long.
const MAX_TIMER_MS = 2_147_483_647;

// Header actions: muted icons that go full ink on a raised fill, at least
// 44px on phones.
const ICON_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40 md:size-9";

interface ChatPanelProps {
  /** "popover" adds a close button and phone safe-area padding. */
  variant: "popover" | "panel";
  onClose?: () => void;
  className?: string;
}

export function ChatPanel({ variant, onClose, className }: ChatPanelProps) {
  const userId = useUserStore((s) => s.user?.id ?? null);
  const messages = useChatStore((s) => s.messages);
  const draft = useChatStore((s) => s.draft);
  const sending = useChatStore((s) => s.sending);
  const error = useChatStore((s) => s.error);
  const remaining = useChatStore((s) => s.remaining);
  const resetAt = useChatStore((s) => s.resetAt);
  const blockedUntil = useChatStore((s) => s.blockedUntil);
  const starters = useChatStore((s) => s.starters);
  const askStarter = useChatStore((s) => s.askStarter);
  const askSchedule = useChatStore((s) => s.askSchedule);
  const bindUser = useChatStore((s) => s.bindUser);
  const setDraft = useChatStore((s) => s.setDraft);
  const send = useChatStore((s) => s.send);
  const clearConversation = useChatStore((s) => s.clearConversation);

  const [now, setNow] = useState(() => Date.now());
  const [reducedMotion] = useState(prefersReducedMotion);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Before paint, so another user's thread never flashes on screen.
  useLayoutEffect(() => {
    bindUser(userId);
  }, [bindUser, userId]);

  // Re-render when the window resets or the block lifts, so the lock, quota
  // line and block screen clear on their own.
  useEffect(() => {
    const waits = [resetAt, blockedUntil]
      .map((at) => (at ? Date.parse(at) - Date.now() : NaN))
      .filter((wait) => Number.isFinite(wait) && wait > 0);
    if (waits.length === 0) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(Math.min(...waits) + 50, MAX_TIMER_MS),
    );
    return () => clearTimeout(timer);
  }, [resetAt, blockedUntil]);

  // Timers can stall while the machine sleeps or the tab is in the
  // background, so recheck the clock whenever the page comes back.
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  // Keep the newest turn in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, sending]);

  // Focus the input when the popover opens, where it won't pop a phone
  // keyboard over the thread. The docked panel never steals page focus.
  useEffect(() => {
    if (
      variant === "popover" &&
      window.matchMedia?.("(pointer: fine)").matches
    ) {
      inputRef.current?.focus();
    }
  }, [variant]);

  const blocked =
    blockedUntil !== null && Date.parse(blockedUntil) > now
      ? blockedUntil
      : null;
  const locked = isChatLocked(remaining, resetAt, now);
  const quota = quotaLabel(remaining, resetAt, now);
  // A rate-limit notice is stale once its window has reset.
  const showError =
    error !== null && !(error.kind === "rate_limited" && resetAt && !locked);
  const canSend = draft.trim().length > 0 && !sending && !locked && !blocked;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (canSend) void send();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) void send();
    }
  };

  return (
    <section
      aria-label="Event assistant"
      className={cn(
        "flex h-full min-h-0 w-full flex-col text-ink",
        // Full screen on phones, so it sits on the page canvas there; the
        // desktop popover and the docked panel are cards.
        variant === "popover"
          ? "bg-canvas pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:bg-surface md:pt-0 md:pb-0"
          : "bg-surface",
        className,
      )}
    >
      <header className="flex items-center gap-3 border-b border-ink/10 py-2 pr-2 pl-4">
        <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-ink/10">
          <PoyoFigure state="still" className="mt-1.5 w-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-normal text-ink">Poyo</h2>
          <p className="truncate text-xs font-light text-ink/55">
            Event and application questions only
          </p>
        </div>
        <button
          type="button"
          onClick={clearConversation}
          disabled={messages.length === 0 && !sending}
          aria-label="Start a new chat"
          title="Start a new chat"
          className={ICON_BUTTON}
        >
          <IconMessagePlus className="size-4.5" strokeWidth={1.5} />
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className={ICON_BUTTON}
          >
            <IconX className="size-4.5" strokeWidth={1.5} />
          </button>
        )}
      </header>

      {/* The block screen covers everything below the header, which keeps
          its close button. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          aria-live="polite"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        >
          {messages.length === 0 && !sending ? (
            <div className="flex h-full flex-col justify-end gap-4 pb-1">
              <div>
                <IdlePoyo className="-ml-1 mb-2 w-20" />
                <p className="text-xl font-light tracking-tight text-ink">
                  Ask about the event
                </p>
                <p className="mt-1 text-sm font-light text-ink/65">
                  Schedule, logistics, RSVPs, or your application.
                </p>
              </div>
              {/* Starters are answered without the model, so they stay
                available when the hourly questions run out. */}
              <div className="flex flex-col items-start gap-2">
                <button
                  type="button"
                  onClick={() => void askSchedule()}
                  disabled={sending || blocked !== null}
                  className={STARTER_BUTTON}
                >
                  {SCHEDULE_QUESTION}
                </button>
                {starters.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => void askStarter(starter)}
                    disabled={sending || blocked !== null}
                    className={STARTER_BUTTON}
                  >
                    {starter.question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {messages.map((entry) =>
                entry.role === "user" ? (
                  <div key={entry.id} className="flex justify-end">
                    <p className="max-w-[85%] rounded-2xl rounded-br-md bg-tide/20 px-3.5 py-2.5 text-sm leading-relaxed font-light break-words whitespace-pre-wrap text-ink">
                      {entry.content}
                    </p>
                  </div>
                ) : (
                  <p
                    key={entry.id}
                    className="max-w-full text-sm leading-relaxed font-light break-words whitespace-pre-wrap text-ink/85"
                  >
                    {entry.content}
                  </p>
                ),
              )}
              {sending && (
                <div className="flex items-center gap-2 text-xs font-light text-ink/55">
                  <PoyoFigure
                    state={reducedMotion ? "still" : "thinking"}
                    className="w-8"
                  />
                  Thinking…
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-ink/10 p-3">
          {showError && error && (
            <p
              role="alert"
              className="mb-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs font-light text-destructive"
            >
              {error.message}
            </p>
          )}
          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-2 rounded-2xl border border-ink/15 bg-transparent p-1.5 transition-colors focus-within:border-ink/40"
          >
            <Textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={MAX_MESSAGE_LENGTH}
              rows={1}
              disabled={locked || blocked !== null}
              // Read-only, not disabled, while sending so focus stays put and
              // a failed question can go back into an untouched input.
              readOnly={sending}
              aria-label="Ask a question"
              placeholder={
                locked ? "Out of questions for now" : "Ask a question…"
              }
              // Keeps the Textarea's 16px phone text so iOS doesn't zoom in
              // on focus.
              className="max-h-32 min-h-9 resize-none border-0 bg-transparent px-2.5 py-2 font-light shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!canSend}
              aria-label="Send"
              className="size-9 shrink-0 rounded-full bg-tide text-white hover:bg-tide-hover disabled:bg-ink/10 disabled:text-ink/40 disabled:opacity-100"
            >
              <IconArrowUp className="size-4.5" strokeWidth={2} />
            </Button>
          </form>
          {(quota || draft.length > COUNTER_THRESHOLD) && (
            <div className="mt-2 flex items-center justify-between gap-3 px-1 text-[11px] font-light text-ink/65 tabular-nums">
              <p>{quota}</p>
              {draft.length > COUNTER_THRESHOLD && (
                <p
                  className={cn(
                    draft.length >= MAX_MESSAGE_LENGTH && "text-destructive",
                  )}
                >
                  {draft.length}/{MAX_MESSAGE_LENGTH}
                </p>
              )}
            </div>
          )}
          <p className="mt-1.5 px-1 text-[11px] leading-snug font-light text-ink/65">
            Answers come from what the organizers shared and may be wrong.
            Double-check anything important.
          </p>
        </div>

        {blocked && (
          <div
            role="alert"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-red-600/80 px-6 text-center text-white backdrop-blur-[2px]"
          >
            <IconX className="size-20" strokeWidth={2.5} aria-hidden />
            <p className="text-3xl font-normal tracking-tight">bro.</p>
            <p className="text-sm font-light text-white/85">
              You can chat with Poyo again at {formatResetTime(blocked)}.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
