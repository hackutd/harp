import type { Options } from "canvas-confetti";

// canvas-confetti needs literal hex, matching the hacker palette in index.css.
const BLUE = "#0081E6";
const NAVY = "#001E4D";
const INK = "#FFFFFF";

/** Classic party confetti, for celebrations outside the hacker palette. */
export const PARTY_COLORS = [
  "#FF4D6D",
  "#FFB703",
  "#FFE14D",
  "#2DD881",
  "#26CCFF",
  "#7B61FF",
  "#FF5BD1",
];

/**
 * Fires a confetti burst using canvas-confetti.
 * Dynamically imported so the library is only loaded when needed.
 */
async function fireConfetti(options: Options): Promise<void> {
  const confetti = (await import("canvas-confetti")).default;
  confetti(options);
}

/**
 * Submit variant — restrained, geometric, palette-only, center-origin.
 */
export function fireSubmitConfetti(): void {
  void fireConfetti({
    particleCount: 40,
    spread: 70,
    origin: { x: 0.5, y: 0.4 },
    startVelocity: 25,
    gravity: 0.8,
    scalar: 0.8,
    shapes: ["square"],
    colors: [BLUE, BLUE, INK, NAVY],
  });
}

/**
 * Accepted variant — blue and white plus the success green, multi-angle.
 * `colors` replaces that palette in every burst.
 */
export async function fireAcceptedConfetti(colors?: string[]): Promise<void> {
  const confettiModule = await import("canvas-confetti");
  const confetti = confettiModule.default;
  const accentColor = getComputedStyle(document.documentElement)
    .getPropertyValue("--portal-green")
    .trim();

  // First burst — center, diverse shapes
  confetti({
    particleCount: 50,
    spread: 100,
    origin: { x: 0.5, y: 0.35 },
    startVelocity: 35,
    gravity: 0.7,
    scalar: 1,
    shapes: ["square", "circle"],
    colors: colors ?? [BLUE, INK, accentColor],
  });

  // Second burst — slight delay, from the left
  setTimeout(() => {
    confetti({
      particleCount: 30,
      spread: 80,
      angle: 70,
      origin: { x: 0.2, y: 0.3 },
      startVelocity: 30,
      gravity: 0.6,
      scalar: 0.9,
      shapes: ["square"],
      colors: colors ?? [INK, accentColor, BLUE],
    });
  }, 150);

  // Third burst — from the right
  setTimeout(() => {
    confetti({
      particleCount: 30,
      spread: 80,
      angle: 110,
      origin: { x: 0.8, y: 0.3 },
      startVelocity: 30,
      gravity: 0.6,
      scalar: 0.9,
      shapes: ["square"],
      colors: colors ?? [INK, accentColor, BLUE],
    });
  }, 300);

  // Fourth burst — big finale at center-top
  setTimeout(() => {
    confetti({
      particleCount: 60,
      spread: 120,
      origin: { x: 0.5, y: 0.2 },
      startVelocity: 40,
      gravity: 0.5,
      scalar: 1.1,
      shapes: ["square", "circle"],
      colors: colors ?? [BLUE, INK, accentColor],
    });
  }, 500);
}
