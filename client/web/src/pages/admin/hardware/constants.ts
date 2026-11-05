export const ALLOWED_PHOTO_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

// Guards against picking something enormous; photos are downscaled and
// re-encoded before upload.
export const MAX_PHOTO_SOURCE_BYTES = 10 * 1024 * 1024;

// Under the backend's 1 MB decoded limit, since readJSON caps the request body
// at 1 MB and base64 inflates by ~4/3.
export const MAX_PHOTO_BYTES = 750 * 1024;

/** How often the request queue refreshes while the desk has it open. */
export const REQUEST_POLL_MS = 15_000;
