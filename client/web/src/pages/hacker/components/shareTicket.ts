import { toCanvas } from "html-to-image";

import { postRequest } from "@/shared/lib/api";
import { uploadPhotoToSignedURL } from "@/shared/photo";

// LinkedIn's link image is 1.91:1; anything else gets cropped.
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 628;

export const TICKET_FILE_NAME = "hackutd-zero-day-ticket.jpg";
export const TICKET_DOWNLOAD_FILE_NAME = "hackutd-zero-day-ticket.png";

// shortcut: fixed event name and dates, read them from the hackathon config if
// the copy should follow settings.
const SHARE_TEXT =
  "⟩_ ACCESS GRANTED: HackUTD Zero Day! 🎟️ See you at UTD November 7-8.";

/** The post LinkedIn opens with; the link at the end becomes the preview. */
export function linkedInShareURL(shareURL: string): string {
  const text = `${SHARE_TEXT}\n\n${shareURL}`;
  return `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`;
}

/**
 * Phones and tablets. The LinkedIn app claims linkedin.com/feed as a universal
 * link and drops the query, so the post URL only opens the app there; the
 * share sheet hands it the image instead.
 */
export function isTouchDevice(): boolean {
  return (
    typeof navigator.canShare === "function" &&
    window.matchMedia("(hover: none) and (pointer: coarse)").matches
  );
}

/**
 * Opens the system share sheet with the ticket image and the post text.
 * Resolves false when this browser can't share files; closing the sheet
 * without picking an app counts as done.
 */
export async function shareTicketImage(file: File): Promise<boolean> {
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], text: SHARE_TEXT });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return true;
    throw err;
  }
  return true;
}

export function downloadTicketImage(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  // Safari needs the URL alive until the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Renders until `ready` passes, or returns the last try. WebKit (every iOS
 * browser) paints the <img>s inside html-to-image's SVG only once an earlier
 * render has decoded them, so a first shot can come out as bare text.
 */
export async function renderUntil<T>(
  render: () => Promise<T>,
  ready: (shot: T) => boolean,
  attempts = 4,
): Promise<T> {
  for (let i = 1; ; i++) {
    const shot = await render();
    if (i >= attempts || ready(shot)) return shot;
  }
}

/** The art is opaque on the stub, right of every line of text. */
function artPainted(shot: HTMLCanvasElement): boolean {
  const pixel = shot
    .getContext("2d")
    ?.getImageData(Math.floor(shot.width * 0.92), shot.height >> 1, 1, 1);
  return !pixel || pixel.data[3] > 0;
}

function toFile(
  canvas: HTMLCanvasElement,
  name: string,
  type: string,
  quality?: number,
): Promise<File> {
  return new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b
          ? resolve(new File([b], name, { type }))
          : reject(new Error("Snapshot failed")),
      type,
      quality,
    ),
  );
}

/** The printed ticket alone, on a transparent canvas. */
async function renderTicket(ticket: HTMLElement): Promise<HTMLCanvasElement> {
  // The ticket may have just mounted; its height comes from the art.
  await Promise.all([
    document.fonts.ready,
    ...Array.from(ticket.querySelectorAll("img"), (img) =>
      img.decode().catch(() => {}),
    ),
  ]);
  return renderUntil(
    () =>
      toCanvas(ticket, {
        pixelRatio: Math.max(2, IMAGE_WIDTH / ticket.offsetWidth),
        // The live ticket may still be mid-print; snapshot it at rest.
        style: { animation: "none", transform: "none", filter: "none" },
      }),
    artPainted,
  );
}

/** The ticket as a JPEG, centred on black at LinkedIn's size. */
function ticketJPEG(shot: HTMLCanvasElement): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  const scale = Math.min(
    (IMAGE_WIDTH * 0.88) / shot.width,
    (IMAGE_HEIGHT * 0.88) / shot.height,
  );
  const w = shot.width * scale;
  const h = shot.height * scale;
  ctx.drawImage(shot, (IMAGE_WIDTH - w) / 2, (IMAGE_HEIGHT - h) / 2, w, h);
  return toFile(canvas, TICKET_FILE_NAME, "image/jpeg", 0.9);
}

/** The ticket as a PNG with nothing behind it, for saving. */
function ticketPNG(shot: HTMLCanvasElement): Promise<File> {
  return toFile(shot, TICKET_DOWNLOAD_FILE_NAME, "image/png");
}

/**
 * Uploads the snapshot for the public link's preview and returns that link
 * (/t/{applicationID}, served by the backend).
 */
async function uploadTicket(image: Promise<File>): Promise<string> {
  const [file, res] = await Promise.all([
    image,
    postRequest<{ upload_url: string; share_url: string }>(
      "/applications/me/ticket-upload-url",
      {},
      "ticket share link",
    ),
  ]);
  if (res.status !== 200 || !res.data) {
    throw new Error(res.error ?? "Couldn't create your share link");
  }
  const upload = await uploadPhotoToSignedURL(res.data.upload_url, file);
  if (upload.error) throw new Error(upload.error);
  return res.data.share_url;
}

/** Runs once and shares the result; a failure is retried on the next call. */
function memoized<T>(run: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () =>
    (pending ??= run().catch((err: unknown) => {
      pending = null;
      throw err;
    }));
}

export interface PreparedTicket {
  /** The snapshot on black, handed to the phone share sheet. */
  image: () => Promise<File>;
  /** The snapshot alone on a transparent background, for the download. */
  download: () => Promise<File>;
  /** The public link whose preview is the uploaded snapshot. */
  shareURL: () => Promise<string>;
}

/**
 * Starts the snapshot and its upload as soon as the ticket is on screen, so
 * by the time the buttons show they only have to hand the result on.
 */
export function prepareTicket(ticket: HTMLElement): PreparedTicket {
  const shot = memoized(() => renderTicket(ticket));
  const image = memoized(async () => ticketJPEG(await shot()));
  const download = memoized(async () => ticketPNG(await shot()));
  const shareURL = memoized(() => uploadTicket(image()));
  shareURL().catch(() => {}); // reported by whichever button needs it
  return { image, download, shareURL };
}
