import { IconAlertCircle } from "@tabler/icons-react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { useQrScanner } from "@/shared/hooks";
import { parseScanned } from "@/shared/lib/connect-code";
import { cn } from "@/shared/lib/utils";

interface ConnectScannerProps {
  className?: string;
}

/**
 * Camera scanner for in-person connect codes: someone's My Code QR opens
 * their directory card, a sponsor's booth QR opens their booth page. In the
 * installed app this matters on iOS, where the system camera opens links in
 * Safari instead.
 */
export function ConnectScanner({ className }: ConnectScannerProps) {
  const navigate = useNavigate();
  const [unknown, setUnknown] = useState(false);

  const handleDetect = useCallback(
    (text: string) => {
      const code = parseScanned(text);
      if (!code) {
        setUnknown(true);
        return;
      }
      navigate(code.kind === "user" ? `/u/${code.id}` : `/s/${code.id}`);
    },
    [navigate],
  );

  const { videoRef, error, mirrored } = useQrScanner({
    enabled: true,
    paused: unknown,
    onDetect: handleDetect,
  });

  return (
    <div
      data-hacker-keep-black
      className={cn(
        "relative aspect-square w-full overflow-hidden rounded-xl bg-black",
        className,
      )}
    >
      {error ? (
        <div className="flex h-full items-center justify-center p-8 text-center">
          <div className="space-y-3 text-white/85">
            <IconAlertCircle className="mx-auto size-8" strokeWidth={1.5} />
            <p className="text-sm font-light">{error}</p>
          </div>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            className={cn(
              "h-full w-full object-cover",
              mirrored && "-scale-x-100",
            )}
            playsInline
            muted
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="size-56 rounded-xl border-2 border-white/25"
              style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.5)" }}
            />
          </div>
        </>
      )}

      {unknown && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-canvas/95 px-6 text-center">
          <p className="text-base font-normal text-ink">
            That isn&apos;t a person or booth code
          </p>
          <Button
            variant="outline"
            onClick={() => setUnknown(false)}
            className="h-11 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
          >
            Scan again
          </Button>
        </div>
      )}
    </div>
  );
}
