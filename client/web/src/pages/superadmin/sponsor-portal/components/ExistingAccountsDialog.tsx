import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import type { UserRole } from "@/types";

import type { ExistingAccounts } from "../store";
import type { ExistingUser } from "../types";

const ROLE_LABELS: Record<UserRole, string> = {
  hacker: "Hacker",
  admin: "Admin",
  super_admin: "Super Admin",
  sponsor: "Sponsor",
};

const ROLE_BADGES: Record<UserRole, string> = {
  hacker: BADGE_COLORS.neutral,
  admin: BADGE_COLORS.blue,
  super_admin: BADGE_COLORS.purple,
  sponsor: BADGE_COLORS.orange,
};

function displayName(user: ExistingUser): string | null {
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  return name || null;
}

interface ExistingAccountsDialogProps {
  existing: ExistingAccounts | null;
  switchingUserId: string | null;
  onMakeSponsor: (user: ExistingUser) => void;
  onDismiss: () => void;
}

/**
 * Shown after saving an access entry that matches accounts which already
 * exist. A grant never changes an existing account's role, so this is where
 * the super admin learns that, and can switch a hacker over right away.
 * Admins are never offered the switch: the sponsor role would lock them out
 * of their own portal.
 */
export function ExistingAccountsDialog({
  existing,
  switchingUserId,
  onMakeSponsor,
  onDismiss,
}: ExistingAccountsDialogProps) {
  const target = existing?.access.domain
    ? `@${existing.access.domain}`
    : (existing?.access.email ?? "");
  const hackers =
    existing?.users.filter((u) => u.role === "hacker").length ?? 0;

  return (
    <Dialog open={existing !== null} onOpenChange={(o) => !o && onDismiss()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {existing?.count === 1
              ? "An account already exists for"
              : `${existing?.count} accounts already exist for`}{" "}
            <span className="font-mono text-base">{target}</span>
          </DialogTitle>
          <DialogDescription>
            Granting access does not change the role of an account that already
            exists.{" "}
            {hackers > 0
              ? "Hackers listed here are offered the sponsor portal the next time they open the app, or you can switch them now."
              : "Nobody here is a hacker, so there is nothing to switch."}
          </DialogDescription>
        </DialogHeader>

        <ul className="divide-y rounded-md border">
          {existing?.users.map((user) => {
            const name = displayName(user);
            return (
              <li
                key={user.id}
                className="flex items-center gap-3 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  {name && <div className="truncate font-medium">{name}</div>}
                  <div className="truncate font-mono text-xs text-muted-foreground">
                    {user.email}
                  </div>
                </div>
                <Badge className={ROLE_BADGES[user.role]}>
                  {ROLE_LABELS[user.role]}
                </Badge>
                {user.role === "hacker" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onMakeSponsor(user)}
                    disabled={switchingUserId !== null}
                    loading={switchingUserId === user.id}
                  >
                    Make sponsor
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {existing && existing.count > existing.users.length && (
          <p className="text-xs text-muted-foreground">
            Showing {existing.users.length} of {existing.count}. Find the rest
            in Users. A domain shared by this many accounts is probably not a
            sponsor&apos;s.
          </p>
        )}

        <DialogFooter>
          <Button onClick={onDismiss} disabled={switchingUserId !== null}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
