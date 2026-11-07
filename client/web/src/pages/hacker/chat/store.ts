import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { getSchedule } from "@/pages/hacker/schedule/api";
import { SCHEDULE_QUESTION } from "@/shared/lib/chat";

import { fetchChatStatus, sendChat } from "./api";
import { SCHEDULE_UNAVAILABLE, scheduleAnswer } from "./schedule";
import type { ChatEntry, ChatError, ChatMessage, ChatStarter } from "./types";

/** Longest question the server accepts. */
export const MAX_MESSAGE_LENGTH = 1000;
/** The server takes at most this many turns per request. */
export const MAX_HISTORY = 10;

export const UNAVAILABLE_MESSAGE = "The assistant isn't available right now.";
const FAILED_MESSAGE = "Something went wrong. Please try again.";
const BUSY_MESSAGE =
  "Too many requests right now. Wait a moment and try again.";
// The question budget's 429 opens with this (chatRateLimitedResponse in
// cmd/api/chat.go). Any other 429 is the global request limiter, which clears
// within seconds and spends nothing from the budget.
const BUDGET_SPENT_PREFIX = "You've used all";
// How long a block lasts (chatInjectionBlockDuration in cmd/api/chat_guard.go),
// assumed until /chat/status reports the real end.
const BLOCK_MS = 12 * 60 * 60 * 1000;
// A canned answer waits this long, so it reads as a reply rather than a flash.
const CANNED_REPLY_MS = 600;

export interface ChatState {
  /** Whether hackers can use the assistant; null until the server says. */
  enabled: boolean | null;
  /** The user this conversation belongs to; a different user starts fresh. */
  ownerId: string | null;
  messages: ChatEntry[];
  draft: string;
  sending: boolean;
  error: ChatError | null;
  /** Prompts left in the current window, once the server has told us. */
  remaining: number | null;
  resetAt: string | null;
  /** Each person's hourly budget, from the status check. */
  perHour: number | null;
  /** Set while this account is blocked for a prompt-injection attempt. */
  blockedUntil: string | null;
  /** The super admins' starter questions, answered without the model. */
  starters: ChatStarter[];
  loadStatus: () => Promise<void>;
  bindUser: (userId: string | null) => void;
  setDraft: (draft: string) => void;
  send: () => Promise<void>;
  /** Asks a starter question; free, since it never reaches the model. */
  askStarter: (starter: ChatStarter) => Promise<void>;
  /** Asks what's on now and next, answered from the schedule. */
  askSchedule: () => Promise<void>;
  clearConversation: () => void;
}

// Bumped whenever the conversation is thrown away, so a reply that lands for
// a conversation that no longer exists is dropped instead of appended.
let generation = 0;
let entryCounter = 0;

function entryId(): string {
  entryCounter += 1;
  return `${Date.now().toString(36)}-${entryCounter}`;
}

/**
 * The request payload: the last MAX_HISTORY turns, each capped at the
 * server's per-message limit (a long earlier reply would otherwise make every
 * follow-up fail validation).
 */
export function toRequestMessages(entries: ChatEntry[]): ChatMessage[] {
  return entries.slice(-MAX_HISTORY).map(({ role, content }) => ({
    role,
    content: content.slice(0, MAX_MESSAGE_LENGTH),
  }));
}

/** The thread without the unanswered question an error left on screen. */
function answered(entries: ChatEntry[]): ChatEntry[] {
  return entries.filter((m) => !m.failed);
}

function markFailed(entries: ChatEntry[], id: string): ChatEntry[] {
  return entries.map((m) => (m.id === id ? { ...m, failed: true } : m));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scheduleReply(): Promise<string> {
  const res = await getSchedule();
  if (res.status !== 200 || !res.data) return SCHEDULE_UNAVAILABLE;
  return scheduleAnswer(res.data.schedule ?? [], Date.now());
}

function errorFor(status: number, serverError?: string): ChatError {
  if (status === 429) {
    return serverError?.startsWith(BUDGET_SPENT_PREFIX)
      ? { kind: "rate_limited", message: serverError }
      : { kind: "failed", message: BUSY_MESSAGE };
  }
  if (status === 503) {
    return { kind: "unavailable", message: UNAVAILABLE_MESSAGE };
  }
  if (status === 400 && serverError) {
    return { kind: "failed", message: serverError };
  }
  return { kind: "failed", message: FAILED_MESSAGE };
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => {
      // Shows a question and an answer worked out here, never by the model,
      // so it costs nothing from the hourly budget.
      const answerLocally = async (
        question: string,
        answer: () => Promise<string>,
      ) => {
        if (get().sending) return;
        const current = generation;
        set((s) => ({
          messages: [
            ...answered(s.messages),
            { id: entryId(), role: "user", content: question },
          ],
          sending: true,
          error: null,
        }));
        const [reply] = await Promise.all([answer(), delay(CANNED_REPLY_MS)]);
        if (current !== generation) return;
        set((s) => ({
          messages: [
            ...s.messages,
            { id: entryId(), role: "assistant", content: reply },
          ],
          sending: false,
        }));
      };

      return {
        enabled: null,
        ownerId: null,
        messages: [],
        draft: "",
        sending: false,
        error: null,
        remaining: null,
        resetAt: null,
        perHour: null,
        blockedUntil: null,
        starters: [],

        loadStatus: async () => {
          const res = await fetchChatStatus();
          // On a failed check, keep what this tab last knew.
          if (res.status === 200 && res.data) {
            set({
              enabled: res.data.enabled,
              // The server's count wins over what this tab last saw, since
              // other tabs and devices spend the same budget.
              remaining: res.data.remaining ?? null,
              resetAt: res.data.reset_at ?? null,
              perHour: res.data.requests_per_hour ?? null,
              blockedUntil: res.data.blocked_until ?? null,
              starters: res.data.starters ?? [],
            });
          }
        },

        bindUser: (userId) => {
          if (!userId || userId === get().ownerId) return;
          if (get().ownerId !== null) {
            // Another account signed in on this tab: never show it the
            // previous user's conversation or budget.
            generation += 1;
            set({
              messages: [],
              draft: "",
              sending: false,
              error: null,
              remaining: null,
              resetAt: null,
              blockedUntil: null,
            });
          }
          set({ ownerId: userId });
        },

        setDraft: (draft) => set({ draft }),

        send: async () => {
          const { draft, sending, messages } = get();
          const content = draft.trim();
          if (!content || sending) return;
          if (content.length > MAX_MESSAGE_LENGTH) {
            set({
              error: {
                kind: "failed",
                message: `Questions can be up to ${MAX_MESSAGE_LENGTH} characters.`,
              },
            });
            return;
          }

          const question: ChatEntry = { id: entryId(), role: "user", content };
          const history = [...answered(messages), question];
          const current = generation;
          set({ messages: history, draft: "", sending: true, error: null });

          const res = await sendChat({ messages: toRequestMessages(history) });
          if (current !== generation) return;

          if (res.status === 200 && res.data) {
            const { reply, remaining, reset_at } = res.data;
            set((s) => ({
              messages: [
                ...s.messages,
                { id: entryId(), role: "assistant", content: reply },
              ],
              sending: false,
              remaining,
              resetAt: reset_at ?? null,
            }));
            return;
          }

          // Blocked, either just now by this question or earlier on another
          // device: the question stays above Poyo's refusal but is never sent
          // again, and the status check says until when.
          if (res.status === 403) {
            set((s) => ({
              messages: markFailed(s.messages, question.id),
              sending: false,
              blockedUntil:
                s.blockedUntil ?? new Date(Date.now() + BLOCK_MS).toISOString(),
            }));
            void get().loadStatus();
            return;
          }

          // Refused as an injection attempt, with a warning: the question
          // stays above the warning but isn't handed back, since asking it
          // again (or sending it along as history) would block the chat.
          if (res.status === 422) {
            set((s) => ({
              messages: markFailed(s.messages, question.id),
              sending: false,
              error: { kind: "failed", message: res.error ?? FAILED_MESSAGE },
            }));
            return;
          }

          // The question was not answered: it stays above the error, and goes
          // back into the input so the hacker can retry without retyping.
          const error = errorFor(res.status, res.error);
          set((s) => ({
            messages: markFailed(s.messages, question.id),
            draft: s.draft || content,
            sending: false,
            error,
            // A stored reset time that has already passed belongs to an older
            // window (another tab or device spent this one), so drop it rather
            // than let it hide the server's message.
            ...(error.kind === "rate_limited"
              ? {
                  remaining: 0,
                  resetAt:
                    s.resetAt && Date.parse(s.resetAt) > Date.now()
                      ? s.resetAt
                      : null,
                }
              : {}),
          }));
        },

        askStarter: (starter) =>
          answerLocally(starter.question, async () => starter.answer),

        askSchedule: () => answerLocally(SCHEDULE_QUESTION, scheduleReply),

        clearConversation: () => {
          generation += 1;
          // The budget is per user, not per conversation, so it is kept.
          set({ messages: [], draft: "", sending: false, error: null });
        },
      };
    },
    {
      name: "harp-hacker-chat",
      version: 1,
      // Scoped to the tab: the thread survives navigation and reloads but not
      // closing the tab.
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        // Kept so a reload lays the page out right away instead of shifting
        // once the status check answers.
        enabled: s.enabled,
        ownerId: s.ownerId,
        // A question still in flight is the last entry; a reload would lose
        // its reply, so it is not kept as an unanswered turn.
        // The error that explains a failed question isn't kept either.
        messages: answered(s.sending ? s.messages.slice(0, -1) : s.messages),
        remaining: s.remaining,
        resetAt: s.resetAt,
        perHour: s.perHour,
        blockedUntil: s.blockedUntil,
      }),
    },
  ),
);
