import qrcode from "qrcode-generator";

import { boothCodeURL } from "./connect-code";

// Modules of blank border every scanner expects around a QR.
const QUIET_ZONE = 4;

function makeQr(url: string) {
  const qr = qrcode(0, "M");
  qr.addData(url, "Byte");
  qr.make();
  return qr;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** The QR for a sponsor's booth table, as a scalable SVG string. */
export function boothQrSvg(sponsorId: string): string {
  return makeQr(boothCodeURL(sponsorId)).createSvgTag({
    cellSize: 16,
    margin: QUIET_ZONE,
    scalable: true,
  });
}

/** Saves the QR for a sponsor's booth table as a print-ready SVG. */
export function downloadBoothQr(sponsorId: string, sponsorName: string) {
  saveBlob(
    new Blob([boothQrSvg(sponsorId)], { type: "image/svg+xml" }),
    `${sponsorName.replace(/[^\w-]+/g, "_")}_booth_qr.svg`,
  );
}

/** A QR as a PNG file, black on white, about `size` pixels square. */
export function qrPngFile(url: string, filename: string, size = 1024): File {
  const qr = makeQr(url);
  const modules = qr.getModuleCount() + 2 * QUIET_ZONE;
  const cell = Math.max(1, Math.floor(size / modules));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = cell * modules;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let col = 0; col < qr.getModuleCount(); col++) {
      if (qr.isDark(row, col)) {
        ctx.fillRect(
          (col + QUIET_ZONE) * cell,
          (row + QUIET_ZONE) * cell,
          cell,
          cell,
        );
      }
    }
  }
  // Synchronous on purpose: Safari only shares within the tap that asked.
  const bytes = atob(canvas.toDataURL("image/png").split(",")[1]);
  return new File([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], filename, {
    type: "image/png",
  });
}

/**
 * Saves a QR to the device: the share sheet where it takes files (phones,
 * so "Save Image" puts it in Photos; a plain download in an installed iOS app
 * opens the image with no way back), a download everywhere else.
 */
export async function saveQrPng(url: string, filename: string) {
  const file = qrPngFile(url, filename);
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Refused for another reason: fall back to a download.
    }
  }
  saveBlob(file, filename);
}
