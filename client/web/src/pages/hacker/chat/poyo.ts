/*
 * Poyo, the assistant's mascot. The animations are the "Poyo developer pack"
 * SVGs in public/mascots/poyo/ (SMIL, transparent, 224x208); still.svg is the
 * pack's static idle pose, used for reduced motion. They are left out of the
 * service worker's precache (vite.config.ts), so each one downloads the first
 * time it plays.
 */

export type PoyoState =
  | "idle"
  | "walk"
  | "wave"
  | "cheer"
  | "paws-together"
  | "blush"
  | "look-around"
  | "squint"
  | "curious"
  | "thinking"
  | "cheeky";

/** One loop of each animation, from the pack's manifest.json. */
export const POYO_LOOP_MS: Record<PoyoState, number> = {
  idle: 4800,
  walk: 1120,
  wave: 2985,
  cheer: 3465,
  "paws-together": 3660,
  blush: 5040,
  "look-around": 6400,
  squint: 3170,
  curious: 4520,
  thinking: 5060,
  cheeky: 4490,
};

/** The variations Poyo picks from at random between plain idles. */
export const POYO_IDLE_VARIANTS: readonly PoyoState[] = [
  "look-around",
  "blush",
  "curious",
  "squint",
  "paws-together",
  "cheeky",
  "cheer",
  "thinking",
];

/** Walking in plays the walk cycle this many times. */
export const POYO_WALK_LOOPS = 2;
export const POYO_WALK_MS = POYO_WALK_LOOPS * POYO_LOOP_MS.walk;

export const POYO_STILL_SRC = "/mascots/poyo/still.svg";

/** Our own addition to the pack: the still pose with worried brows and a
 * tear, for a blocked account. */
export const POYO_SAD_SRC = "/mascots/poyo/sad.svg";

/** How long he stands there sad before walking off. */
export const POYO_SAD_MS = 1800;

/**
 * Message bubbles: the hacker's in the portal blue, Poyo's in a soft gray.
 * The square corner carries an iMessage-style tail (.chat-tail-* in
 * index.css). Shared by the chat thread and the launcher's nudges.
 */
export const BUBBLE =
  "rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap";
export const POYO_BUBBLE = "bg-surface-2 font-light text-ink";

/** What Poyo says now and then from the corner while the chat is closed. */
export const POYO_NUDGES: readonly string[] = [
  "You got this! 💪",
  "Need a hand? Just ask me!",
  "Don't forget to drink some water 💧",
  "Stretch break? Your back will thank you",
];
export const POYO_NUDGE_FIRST_MS = 90_000;
export const POYO_NUDGE_EVERY_MS = 5 * 60_000;
export const POYO_NUDGE_SHOW_MS = 6_000;

/** His profile picture in the chat header: Poyo at his laptop. */
export const POYO_AVATAR_SRC = "/mascots/poyo/avatar-laptop.png";

export function poyoSrc(state: PoyoState): string {
  return `/mascots/poyo/${state}.svg`;
}

export interface PoyoStep {
  state: PoyoState;
  durationMs: number;
}

/** Where every idle cycle starts: one loop of plain idle, so a variation
 * follows every few seconds. */
export const POYO_IDLE_STEP: PoyoStep = {
  state: "idle",
  durationMs: POYO_LOOP_MS.idle,
};

/**
 * What Poyo does after `current`. Plain idle alternates with a random
 * variation, never the one just played.
 * A short variation plays twice so it doesn't read as a blip.
 */
export function nextPoyoStep(
  current: PoyoState,
  lastVariant: PoyoState | null,
  random: () => number = Math.random,
): PoyoStep {
  if (current !== "idle") return POYO_IDLE_STEP;
  const choices = POYO_IDLE_VARIANTS.filter((s) => s !== lastVariant);
  const index = Math.min(
    choices.length - 1,
    Math.floor(random() * choices.length),
  );
  const state = choices[index];
  const loop = POYO_LOOP_MS[state];
  return { state, durationMs: loop < 4000 ? loop * 2 : loop };
}

const preloads = new Map<PoyoState, Promise<void>>();

/**
 * Resolves once the animation is in the browser cache, so switching to it
 * never leaves Poyo blank while it downloads. A failed load is forgotten so
 * the next call tries again.
 */
export function preloadPoyo(state: PoyoState): Promise<void> {
  let pending = preloads.get(state);
  if (!pending) {
    pending = new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = () => {
        preloads.delete(state);
        resolve();
      };
      img.src = poyoSrc(state);
    });
    preloads.set(state, pending);
  }
  return pending;
}

// Poyo walks in once per tab session; later page loads find him standing.
const ARRIVED_KEY = "harp-poyo-arrived";

export function poyoHasArrived(): boolean {
  try {
    return sessionStorage.getItem(ARRIVED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPoyoArrived(): void {
  try {
    sessionStorage.setItem(ARRIVED_KEY, "1");
  } catch {
    // Storage blocked: he walks in again next load, which is harmless.
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}
