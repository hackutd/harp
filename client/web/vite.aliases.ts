import path from "path";

// Shared by vite.config.ts and vitest.config.ts so tests resolve imports
// exactly like the app does.
export const aliases = {
  "@": path.resolve(__dirname, "./src"),
};
