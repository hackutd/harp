import "./index.css";

import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router/dom";

import { initSuperTokens } from "@/shared/auth";
import { captureInstallPrompt } from "@/shared/install";
import { installNewBuildReload } from "@/shared/lib/new-build-reload";
import { installStaleChunkReload } from "@/shared/lib/stale-chunk-reload";
import { installNotificationNavigation } from "@/shared/push/notification-navigation";

import { Providers } from "./providers";
import { router } from "./routes";

installStaleChunkReload();
installNewBuildReload();
captureInstallPrompt();
installNotificationNavigation((url) => void router.navigate(url));

// Initialize SuperTokens before rendering
initSuperTokens();

ReactDOM.createRoot(document.getElementById("root")!).render(
  // <React.StrictMode>
  <Providers>
    <RouterProvider router={router} />
  </Providers>,
  /* </React.StrictMode>, */
);
