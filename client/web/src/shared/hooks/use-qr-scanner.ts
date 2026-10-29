import type jsQRDecoder from "jsqr";
import { useEffect, useRef, useState } from "react";

interface UseQrScannerOptions {
  enabled: boolean;
  paused: boolean;
  onDetect: (value: string) => void;
}

interface UseQrScannerReturn {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  error: string | null;
  /** Mirror the preview: true for a laptop or front camera, false for a rear one. */
  mirrored: boolean;
}

const DETECTION_INTERVAL_MS = 100; // ~10 FPS

// After a pause, the code last read is ignored until it has been out of view
// this long: "Scan next" with the same QR still held up would read it again,
// and a shop scan would charge twice.
export const REREAD_GAP_MS = 1000;

export interface LastRead {
  value: string | null;
  /** When it was last in view, on the requestAnimationFrame clock. */
  seenAt: number;
}

/** True while `value` is the last code read and hasn't left view since. */
export function isReread(last: LastRead, value: string, now: number): boolean {
  return value === last.value && now - last.seenAt < REREAD_GAP_MS;
}

export function useQrScanner({
  enabled,
  paused,
  onDetect,
}: UseQrScannerOptions): UseQrScannerReturn {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectRef = useRef(onDetect);
  const lastReadRef = useRef<LastRead>({ value: null, seenAt: 0 });
  const [error, setError] = useState<string | null>(null);
  const [mirrored, setMirrored] = useState(false);

  // Keep callback ref current without restarting effects
  useEffect(() => {
    onDetectRef.current = onDetect;
  });

  // Camera lifecycle
  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        // Desktop webcams report "user" or nothing; only a rear camera is "environment".
        setMirrored(
          stream.getVideoTracks()[0]?.getSettings().facingMode !==
            "environment",
        );
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            "Camera access is required for scanning. Please allow camera access and try again.",
          );
        }
      });

    const video = videoRef.current;

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (video) {
        video.srcObject = null;
      }
    };
  }, [enabled]);

  // Detection loop
  useEffect(() => {
    if (!enabled || paused) return;

    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;

    let rafId: number;
    let lastTime = 0;
    let detected = false;
    // Resuming counts as just having seen the last code, so it must leave view first.
    const lastRead = lastReadRef.current;
    lastRead.seenAt = performance.now();
    // Loaded on demand: a static import kept the decoder in the main bundle
    // through the @/shared/hooks barrel.
    let jsQR: typeof jsQRDecoder | undefined;
    void import("jsqr").then((m) => (jsQR = m.default));

    function tick(timestamp: number) {
      rafId = requestAnimationFrame(tick);

      if (detected || !jsQR) return;
      if (timestamp - lastTime < DETECTION_INTERVAL_MS) return;
      lastTime = timestamp;

      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA)
        return;

      const { videoWidth, videoHeight } = video;
      if (videoWidth === 0 || videoHeight === 0) return;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      // Resizing reallocates the canvas, so only do it when the camera changes.
      if (canvas.width !== videoWidth || canvas.height !== videoHeight) {
        canvas.width = videoWidth;
        canvas.height = videoHeight;
      }
      ctx.drawImage(video, 0, 0, videoWidth, videoHeight);

      const imageData = ctx.getImageData(0, 0, videoWidth, videoHeight);
      const result = jsQR(imageData.data, videoWidth, videoHeight);

      if (!result) return;
      if (isReread(lastRead, result.data, timestamp)) {
        lastRead.seenAt = timestamp;
        return;
      }
      detected = true;
      lastRead.value = result.data;
      lastRead.seenAt = timestamp;
      onDetectRef.current(result.data);
    }

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [enabled, paused]);

  return { videoRef, error, mirrored };
}
