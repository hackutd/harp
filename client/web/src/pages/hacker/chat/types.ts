export type ChatRole = "user" | "assistant";

/** One turn as the backend accepts it in POST /v1/chat. */
export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
}

export interface ChatResponse {
  reply: string;
  /** Prompts left in the current window after this one. */
  remaining: number;
  /** RFC3339 time the window resets, when the server knows it. */
  reset_at?: string | null;
}

/** A super admin's starter question with its fixed answer. */
export interface ChatStarter {
  id: string;
  question: string;
  answer: string;
}

/** GET /v1/chat/status: whether hackers can use the assistant right now. */
export interface ChatStatus {
  enabled: boolean;
  /** Each person's hourly question budget, set by super admins. */
  requests_per_hour: number;
  /**
   * The caller's questions left this window and when it resets; both null
   * when no window is open, meaning all of requests_per_hour is left.
   */
  remaining: number | null;
  reset_at: string | null;
  /** Set while this account is blocked for a prompt-injection attempt. */
  blocked_until: string | null;
  starters: ChatStarter[];
}

/** A turn as the chat UI keeps it. */
export interface ChatEntry extends ChatMessage {
  id: string;
  /**
   * A question that got no answer, shown above Poyo's error until the next
   * question or starter replaces it. Never sent as history.
   */
  failed?: boolean;
}

export type ChatErrorKind = "rate_limited" | "unavailable" | "failed";

export interface ChatError {
  kind: ChatErrorKind;
  message: string;
}
