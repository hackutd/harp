import { toCanvas } from "html-to-image";

import { postRequest } from "@/shared/lib/api";
import { uploadPhotoToSignedURL } from "@/shared/photo";

// LinkedIn's link image is 1.91:1; anything else gets cropped.
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 628;

// shortcut: fixed event name and dates, read them from the hackathon config if
// the copy should follow settings.
const SHARE_TEXT =
  "⟩_ ACCESS GRANTED: HackUTD Zero Day! 🎟️ See you at UTD November 7-8.";

/** The post LinkedIn opens with; the link at the end becomes the preview. */
export function linkedInShareURL(shareURL: string): string {
  const text = `${SHARE_TEXT}\n\n${shareURL}`;
  return `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`;
}

/** The printed ticket as a JPEG, centred on black at LinkedIn's size. */
async function snapshotTicket(ticket: HTMLElement): Promise<Blob> {
  const shot = await toCanvas(ticket, {
    pixelRatio: Math.max(2, IMAGE_WIDTH / ticket.offsetWidth),
    // The live ticket may still be mid-print; snapshot it at rest.
    style: { animation: "none", transform: "none", filter: "none" },
  });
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
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Snapshot failed"))),
      "image/jpeg",
      0.9,
    ),
  );
}

/**
 * Uploads a snapshot of the ticket for the public link's preview and returns
 * that link (/t/{applicationID}, served by the backend).
 */
export async function publishTicket(ticket: HTMLElement): Promise<string> {
  const [blob, res] = await Promise.all([
    snapshotTicket(ticket),
    postRequest<{ upload_url: string; share_url: string }>(
      "/applications/me/ticket-upload-url",
      {},
      "ticket share link",
    ),
  ]);
  if (res.status !== 200 || !res.data) {
    throw new Error(res.error ?? "Couldn't create your share link");
  }
  const upload = await uploadPhotoToSignedURL(
    res.data.upload_url,
    new File([blob], "ticket.jpg", { type: "image/jpeg" }),
  );
  if (upload.error) throw new Error(upload.error);
  return res.data.share_url;
}
