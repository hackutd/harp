import qrcode from "qrcode-generator";

import { boothCodeURL } from "./connect-code";

/** The QR for a sponsor's booth table, as a scalable SVG string. */
export function boothQrSvg(sponsorId: string): string {
  const qr = qrcode(0, "M");
  qr.addData(boothCodeURL(sponsorId), "Byte");
  qr.make();
  return qr.createSvgTag({ cellSize: 16, margin: 4, scalable: true });
}

/** Saves the QR for a sponsor's booth table as a print-ready SVG. */
export function downloadBoothQr(sponsorId: string, sponsorName: string) {
  const url = URL.createObjectURL(
    new Blob([boothQrSvg(sponsorId)], { type: "image/svg+xml" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${sponsorName.replace(/[^\w-]+/g, "_")}_booth_qr.svg`;
  link.click();
  URL.revokeObjectURL(url);
}
