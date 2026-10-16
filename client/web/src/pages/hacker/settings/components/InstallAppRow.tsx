import {
  IconBrandAndroid,
  IconBrandApple,
  IconDeviceMobile,
} from "@tabler/icons-react";
import { useState } from "react";

import { InstallGuideDialog } from "@/components/InstallGuideDialog";
import { useInstallPrompt } from "@/shared/install";

/** Opens the add-to-home-screen guide; hidden once the app is installed. */
export function InstallAppRow() {
  const install = useInstallPrompt();
  const [guideOpen, setGuideOpen] = useState(false);
  const Icon =
    install.platform === "ios"
      ? IconBrandApple
      : install.platform === "android"
        ? IconBrandAndroid
        : IconDeviceMobile;

  if (install.installed) return null;

  return (
    <>
      <button
        type="button"
        onClick={() =>
          install.platform === "android" && install.canPromptNatively
            ? void install.promptInstall()
            : setGuideOpen(true)
        }
        className="flex min-h-15 w-full items-center justify-between px-5 py-3.5 text-left transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5"
      >
        <div className="flex items-center gap-3">
          <Icon className="size-4.5 text-ink" strokeWidth={1.5} />
          <div>
            <p className="text-sm font-normal text-ink">Install app</p>
            <p className="text-xs font-light text-ink/65">
              {install.platform === "desktop"
                ? "Add it to your phone's home screen for the full experience"
                : "Add to home screen for the full experience"}
            </p>
          </div>
        </div>
      </button>
      <InstallGuideDialog
        open={guideOpen}
        onOpenChange={setGuideOpen}
        platform={install.platform}
      />
    </>
  );
}
