export interface ChatSettingsUpdate {
  enabled?: boolean;
  requests_per_hour?: number;
}

/** One line of the hacker assistant's knowledge base. */
export interface ChatFact {
  id: string;
  text: string;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface ChatFactListResponse {
  facts: ChatFact[];
}

export interface ChatFactPayload {
  text: string;
  display_order: number;
}

export interface ChatSettings {
  /** The super admin's on/off switch for the assistant. */
  enabled: boolean;
  /** Questions each person may ask per hour; 0 also turns it off. */
  requests_per_hour: number;
  /** Whether the server has a Gemini API key and model. */
  configured: boolean;
}

/** A starter question with the fixed answer it shows. */
export interface ChatStarter {
  id: string;
  question: string;
  answer: string;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface ChatStarterListResponse {
  starters: ChatStarter[];
}

export interface ChatStarterPayload {
  question: string;
  answer: string;
  display_order: number;
}

/** An account barred from the assistant for a prompt-injection attempt. */
export interface ChatBlock {
  user_id: string;
  email: string;
  /** The blocklist phrase the question matched. */
  phrase: string;
  /** The question that tripped the block. */
  message: string;
  blocked_until: string;
  created_at: string;
}

export interface ChatBlockListResponse {
  blocks: ChatBlock[];
}

/** One hackerpack page as the assistant reads it. */
export interface ChatHackerpackPage {
  title: string;
  url: string;
  text: string;
}

/** The assistant's copy of the hackerpack, from the last manual refresh. */
export interface ChatHackerpack {
  /** The saved Notion link a refresh reads; empty until set. */
  url: string;
  /** Null until the first refresh. */
  refreshed_at: string | null;
  /** The link the stored copy was read from. */
  source_url: string;
  pages: ChatHackerpackPage[];
  total_chars: number;
  /** Pages the last refresh couldn't read; the rest were saved. */
  warnings: string[];
}
