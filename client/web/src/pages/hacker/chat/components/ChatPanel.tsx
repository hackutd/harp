import { IconArrowUp, IconEraser, IconX } from "@tabler/icons-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SCHEDULE_QUESTION } from "@/shared/lib/chat";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { POYO_AVATAR_SRC, prefersReducedMotion } from "../poyo";
import { MAX_MESSAGE_LENGTH, useChatStore } from "../store";
import { formatResetTime, isChatLocked, quotaLabel } from "../utils";
import { IdlePoyo, LeavingPoyo, PoyoFigure } from "./Poyo";

const STARTER_BUTTON =
  "min-h-11 rounded-full px-4 py-2 text-left text-sm transition-colors active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 md:min-h-9 md:px-3.5 md:text-[13px]";

// Message bubbles: the hacker's in the portal blue on the right, Poyo's in a
// soft gray on the left, with him beside the newest one. The square corner
// carries an iMessage-style tail (.chat-tail-* in index.css).
const BUBBLE =
  "rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap";

// Poyo beside a reply, pulled left and down so the bubble's tail points at
// his mouth. Older replies keep the same gap so the bubbles line up.
const POYO_BESIDE = "-ml-3 w-14 shrink-0 translate-y-8";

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
  const perHour = useChatStore((s) => s.perHour);
  const blockedUntil = useChatStore((s) => s.blockedUntil);
  const starters = useChatStore((s) => s.starters);
  const askStarter = useChatStore((s) => s.askStarter);
  const askSchedule = useChatStore((s) => s.askSchedule);
  const bindUser = useChatStore((s) => s.bindUser);
  const setDraft = useChatStore((s) => s.setDraft);
  const send = useChatStore((s) => s.send);
  const clearConversation = useChatStore((s) => s.clearConversation);

  const [now, setNow] = useState(() => Date.now());
  // The reply on screen when the chat opened (none for an empty chat): its
  // Poyo cheers hello. Later replies' Poyos don't.
  const [openedOn] = useState(() => messages.at(-1)?.id);
  const [reducedMotion] = useState(prefersReducedMotion);
  const quotaId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Before paint, so another user's thread never flashes on screen.
  useLayoutEffect(() => {
    bindUser(userId);
  }, [bindUser, userId]);

  // Re-render when the window resets or the block lifts, so the lock, quota
  // line and Poyo's refusal clear on their own.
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
  const quota = quotaLabel(remaining, resetAt, perHour, now);
  // A rate-limit notice is stale once its window has reset.
  const showError =
    error !== null && !(error.kind === "rate_limited" && resetAt && !locked);
  const canSend = draft.trim().length > 0 && !sending && !locked && !blocked;
  // A failed question shows only alongside the error or block that explains
  // it.
  const thread =
    showError || blocked ? messages : messages.filter((m) => !m.failed);
  const empty = thread.length === 0 && !sending && !blocked;

  // Poyo says what went wrong, in red, as his newest reply.
  const errorBubble = showError && error && (
    <div className="mb-3 flex items-end gap-1">
      <IdlePoyo className={POYO_BESIDE} />
      <p
        role="alert"
        className={cn(
          BUBBLE,
          "chat-tail-left max-w-[72%] rounded-bl-none bg-destructive text-white",
        )}
      >
        {error.message}
      </p>
    </div>
  );

  // Blocked: Poyo refuses in red, then walks off.
  const blockBubble = blocked && (
    <div className="mb-3 flex items-end gap-1">
      <LeavingPoyo className={POYO_BESIDE} />
      <p
        role="alert"
        className={cn(
          BUBBLE,
          "chat-tail-left max-w-[72%] rounded-bl-none bg-destructive text-white",
        )}
      >
        How could you try and deceive me? I'm not talking to you until{" "}
        {formatResetTime(blocked)}.
      </p>
    </div>
  );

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
        // The popover's frosted glass lives on its DialogContent (ChatWidget),
        // so the blur survives the open animation; the docked panel is a card.
        variant === "popover"
          ? "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
          : "bg-surface",
        className,
      )}
    >
      <header className="flex items-center gap-3 border-b border-ink/10 py-3 pr-2 pl-3">
        <img
          src={POYO_AVATAR_SRC}
          alt=""
          aria-hidden
          draggable={false}
          width={36}
          height={36}
          className="size-9 shrink-0 rounded-full object-cover"
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-normal text-ink">Poyo</h2>
          <p className="truncate text-xs font-light text-ink/55">
            Your little hackathon buddy
          </p>
        </div>
        {/* Raised so the close icon sits as far from the top edge as from
            the right; the bottom margin keeps the taller phone buttons from
            growing the row, so the avatar keeps even space all round. */}
        <div className="-my-1 flex self-start">
          <button
            type="button"
            onClick={clearConversation}
            disabled={messages.length === 0 && !sending}
            aria-label="Clear chat"
            title="Clear chat"
            className={ICON_BUTTON}
          >
            <IconEraser className="size-4.5" strokeWidth={1.5} />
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
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          aria-live="polite"
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4",
            // Replies need room for Poyo hanging below the last bubble; the
            // welcome sits close to the input instead.
            empty ? "pb-2" : "pb-8",
          )}
        >
          {empty ? (
            <div className="flex h-full flex-col justify-end gap-4">
              {/* An error with no question to sit under (one too long to
                  send) shows here, in place of the welcome. */}
              {errorBubble || (
                <div>
                  <IdlePoyo
                    greet={openedOn === undefined}
                    className="-ml-1 mb-2 w-20"
                  />
                  <p className="text-xl font-light tracking-tight text-ink">
                    Ask about the event
                  </p>
                  <p className="mt-1 text-sm font-light text-ink/65">
                    Schedule, logistics, RSVPs, or your application.
                  </p>
                </div>
              )}
              {/* Starters are answered without the model, so they stay
                available when the hourly questions run out. */}
              <div className="flex flex-col items-start gap-2">
                <button
                  type="button"
                  onClick={() => void askSchedule()}
                  disabled={sending || blocked !== null}
                  className={cn(
                    STARTER_BUTTON,
                    "bg-tide text-white hover:bg-tide-hover",
                  )}
                >
                  {SCHEDULE_QUESTION}
                </button>
                {starters.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => void askStarter(starter)}
                    disabled={sending || blocked !== null}
                    className={cn(
                      STARTER_BUTTON,
                      "border border-tide/30 font-light text-ice hover:bg-tide/10",
                    )}
                  >
                    {starter.question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="-mt-2 pb-1 text-center text-[11px] font-light text-ink/65">
                Double-check anything important.
              </p>
              {thread.map((entry, i) =>
                entry.role === "user" ? (
                  <div key={entry.id} className="flex justify-end pr-1">
                    <p
                      className={cn(
                        BUBBLE,
                        "chat-tail-right max-w-[72%] rounded-br-none bg-tide text-white",
                      )}
                    >
                      {entry.content}
                    </p>
                  </div>
                ) : (
                  <div key={entry.id} className="flex items-end gap-1">
                    {/* One Poyo, beside the newest reply as if still
                        talking, at the launcher's size. Older replies keep
                        his gap so the bubbles line up. */}
                    {i === thread.length - 1 &&
                    !sending &&
                    !errorBubble &&
                    !blockBubble ? (
                      <IdlePoyo
                        greet={entry.id === openedOn}
                        className={POYO_BESIDE}
                      />
                    ) : (
                      <span aria-hidden className={POYO_BESIDE} />
                    )}
                    <p
                      className={cn(
                        BUBBLE,
                        "chat-tail-left max-w-[72%] rounded-bl-none bg-surface-2 font-light text-ink",
                      )}
                    >
                      {entry.content}
                    </p>
                  </div>
                ),
              )}
              {sending && (
                <div className="flex items-end gap-1">
                  <PoyoFigure
                    state={reducedMotion ? "still" : "thinking"}
                    className={POYO_BESIDE}
                  />
                  <p
                    className={cn(
                      BUBBLE,
                      "chat-tail-left flex gap-1 rounded-bl-none bg-surface-2 py-3.5",
                    )}
                  >
                    <span className="sr-only">Poyo is thinking…</span>
                    {[0, 150, 300].map((delay) => (
                      <span
                        key={delay}
                        aria-hidden
                        style={{ animationDelay: `${delay}ms` }}
                        className="size-1.5 animate-pulse rounded-full bg-ink/45 motion-reduce:animate-none"
                      />
                    ))}
                  </p>
                </div>
              )}
              {blockBubble || errorBubble}
            </div>
          )}
        </div>

        <div className="p-3">
          {quota && (
            <p
              id={quotaId}
              className="mb-2 px-1 text-[11px] font-light text-ink/65 tabular-nums"
            >
              {quota}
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
              aria-describedby={quota ? quotaId : undefined}
              placeholder={
                locked && resetAt
                  ? `Out of questions until ${formatResetTime(resetAt)}`
                  : "Ask a question…"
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
          {draft.length > COUNTER_THRESHOLD && (
            <p
              className={cn(
                "mt-2 px-1 text-right text-[11px] font-light text-ink/65 tabular-nums",
                draft.length >= MAX_MESSAGE_LENGTH && "text-destructive",
              )}
            >
              {draft.length}/{MAX_MESSAGE_LENGTH}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
