import { IconLogout, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { signOutExplicitly } from "@/shared/auth";
import { errorAlert } from "@/shared/lib/api";
import { useSettingsDialogStore, useUserStore } from "@/shared/stores";

import { deleteMyAccount } from "../api";

/** Clears the session's user and leaves the portal, closing Settings. */
function useLeave() {
  const navigate = useNavigate();
  const clearUser = useUserStore((s) => s.clearUser);
  const closeSettings = useSettingsDialogStore((s) => s.setOpen);

  return () => {
    closeSettings(false);
    clearUser();
    navigate("/", { replace: true });
  };
}

/** Sign out, at the foot of the Profile page; wrap it in a SettingsGroup. */
export function SignOutRow() {
  const leave = useLeave();

  const handleLogout = async () => {
    await signOutExplicitly();
    leave();
  };

  return (
    <button
      type="button"
      onClick={handleLogout}
      className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-ink/5 focus-visible:bg-ink/5"
    >
      <IconLogout className="size-4.5 text-ink" strokeWidth={1.5} />
      <span className="text-sm font-normal text-ink">Sign out</span>
    </button>
  );
}

const CONFIRM_WORD = "delete";

/**
 * Delete account, in the Settings dialog; wrap it in a SettingsGroup. The
 * user types "delete" to arm the button, so a stray tap cannot erase them.
 */
export function DeleteAccountRow() {
  const leave = useLeave();
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const confirmed = confirmText.trim().toLowerCase() === CONFIRM_WORD;

  const handleDeleteAccount = async () => {
    setDeleting(true);
    const res = await deleteMyAccount();
    if (res.status === 204 || res.status === 200) {
      await signOutExplicitly();
      leave();
    } else {
      errorAlert(res);
      setDeleting(false);
    }
  };

  return (
    <AlertDialog onOpenChange={(open) => !open && setConfirmText("")}>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-destructive/5 focus-visible:bg-destructive/5"
        >
          <IconTrash className="size-4.5 text-destructive" strokeWidth={1.5} />
          <span className="text-sm font-normal text-destructive">
            Delete account
          </span>
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-xl border-ink/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-light tracking-tight text-ink">
            Delete your account?
          </AlertDialogTitle>
          <AlertDialogDescription className="font-light text-ink/65">
            This permanently deletes your account, application, and all
            associated data. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <label
            htmlFor="delete-account-confirm"
            className="block text-sm font-light text-ink/65"
          >
            Type <span className="font-normal text-ink">{CONFIRM_WORD}</span> to
            confirm
          </label>
          <Input
            id="delete-account-confirm"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={deleting}
            className="h-11 rounded-lg border-ink/15"
          />
        </div>
        <AlertDialogFooter className="gap-3">
          <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5">
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDeleteAccount}
            disabled={!confirmed || deleting}
            className="h-11 rounded-full bg-destructive px-6 font-normal text-white hover:bg-destructive-hover"
          >
            {deleting ? "Deleting..." : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
