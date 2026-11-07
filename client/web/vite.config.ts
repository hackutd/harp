import { createReadStream, readFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

import { aliases } from "./vite.aliases";

// https://vite.dev/config/
const apiTarget = process.env.API_PROXY_TARGET || "http://localhost:8080";

// Email clients cannot use Vite's hashed asset URLs because the API renders
// the message independently of the frontend bundle. Emit the optimized title
// artwork at a stable public path in production and serve the same path in dev.
function zeroDayEmailAsset(): Plugin {
  const publicPath = "/email-assets/zero-day-title.webp";
  const sourcePath = path.resolve(__dirname, "./src/assets/title-login.webp");

  return {
    name: "zero-day-email-asset",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?", 1)[0] !== publicPath) {
          next();
          return;
        }
        response.setHeader("Content-Type", "image/webp");
        response.setHeader("Cache-Control", "public, max-age=3600");
        createReadStream(sourcePath).pipe(response);
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: publicPath.slice(1),
        source: readFileSync(sourcePath),
      });
    },
  };
}

export default defineConfig({
  // The release version (bumped by release-please), shown in Settings.
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(
      readFileSync(path.resolve(__dirname, "../../version.txt"), "utf8").trim(),
    ),
  },
  plugins: [
    react(),
    tailwindcss(),
    zeroDayEmailAsset(),
    VitePWA({
      registerType: "autoUpdate",
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectManifest: {
        // No html/js/css: the shell must always come from the network and
        // the fingerprinted bundles are runtime-cached by src/sw.ts.
        globPatterns: ["**/*.{png,svg,ico,webp,woff,woff2}"],
        // Only iOS visitors who open the install guide ever see these, and
        // Poyo's animations (4.7 MB together) load as each one first plays.
        globIgnores: ["install-guide/**", "mascots/**"],
      },
      // Serve the service worker during `vite dev` so push notifications can be
      // tested without a production build. Has no effect on prod builds.
      devOptions: {
        enabled: true,
        type: "module",
      },
      manifest: {
        name: "Zero Day Harp",
        short_name: "Zero Day Harp",
        description:
          "The official hacker portal for HackUTD 2026 Zero Day—applications, event access, schedules, and updates.",
        theme_color: "#020307",
        background_color: "#020307",
        display: "standalone",
        lang: "en-US",
        categories: ["education", "productivity", "social"],
        id: "/",
        scope: "/",
        start_url: "/",
        // Open scanned /u/ and /s/ links in the installed app, reusing its window.
        handle_links: "preferred",
        launch_handler: { client_mode: ["navigate-existing", "auto"] },
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "pwa-maskable-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
  server: {
    port: 3000,
    proxy: {
      "/auth": {
        target: apiTarget,
        changeOrigin: true,
        bypass: (req) => {
          // Frontend routes that React Router should handle
          const frontendRoutes = ["/auth/callback", "/auth/verify"];

          // Check if this is a frontend route (without OAuth query params)
          for (const route of frontendRoutes) {
            if (req.url?.startsWith(route)) {
              // If it has OAuth params (code, error), it's a backend callback - proxy it
              // Exception: /auth/callback/google with params should go to frontend
              const url = new URL(req.url, "http://localhost");
              const hasOAuthParams =
                url.searchParams.has("code") || url.searchParams.has("error");

              // /auth/callback/google is always a frontend route (handles OAuth response)
              if (req.url.startsWith("/auth/callback/google")) {
                return req.url;
              }

              // Other /auth/callback and /auth/verify are frontend routes
              if (!hasOAuthParams) {
                return req.url;
              }
            }
          }
        },
      },
      "/v1": {
        target: apiTarget,
        changeOrigin: true,
      },
      // Public ticket share links (cmd/api/share_ticket.go).
      "^/t/": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // A manual chunk also takes in its deps' shared modules, so a rule for
        // a lazy-only library (Recharts, Radix) pulled the whole chunk into the
        // first page load through clsx and Slot. Leave those to Rollup.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;

          // React core — changes rarely, cache forever
          if (id.includes("react-dom")) return "vendor-react";
          if (id.includes("/react/")) return "vendor-react";

          // Auth — only needed on auth pages + session checks
          if (id.includes("supertokens")) return "vendor-auth";

          // 3D — only the hacker QR city loads it
          if (id.includes("/node_modules/three/")) return "vendor-three";

          // Forms — react-hook-form, zod, resolvers
          if (
            id.includes("react-hook-form") ||
            id.includes("@hookform") ||
            id.includes("/zod/")
          )
            return "vendor-forms";

          // Date/calendar — react-day-picker, date-fns
          if (id.includes("date-fns") || id.includes("react-day-picker"))
            return "vendor-calendar";
        },
      },
    },
  },
  resolve: {
    alias: aliases,
  },
});
