import { IconHistory } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

import { SendHistoryDialog } from "./components/SendHistoryDialog";
import { TemplateEditor } from "./components/TemplateEditor";
import { TemplateList } from "./components/TemplateList";
import { useEmailsStore } from "./store";
import { isDirty } from "./utils";

export default function EmailsPage() {
  const templates = useEmailsStore((s) => s.templates);
  const loadingList = useEmailsStore((s) => s.loadingList);
  const selectedKey = useEmailsStore((s) => s.selectedKey);
  const saving = useEmailsStore((s) => s.saving);
  const fetchTemplates = useEmailsStore((s) => s.fetchTemplates);
  const selectTemplate = useEmailsStore((s) => s.selectTemplate);
  const createCampaign = useEmailsStore((s) => s.createCampaign);

  // A switch away from unsaved edits waits here for confirmation.
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [discardOnCreate, setDiscardOnCreate] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const selectAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchTemplates(controller.signal);
    return () => {
      controller.abort();
      selectAbort.current?.abort();
    };
  }, [fetchTemplates]);

  const open = useCallback(
    (key: string) => {
      selectAbort.current?.abort();
      selectAbort.current = new AbortController();
      selectTemplate(key, selectAbort.current.signal);
    },
    [selectTemplate],
  );

  // Open the first email once the list arrives, or after deleting one.
  const firstKey = templates[0]?.key;
  useEffect(() => {
    if (!selectedKey && firstKey) open(firstKey);
  }, [selectedKey, firstKey, open]);

  const hasUnsavedEdits = () => {
    const { current, draft } = useEmailsStore.getState();
    return (
      current !== null && draft !== null && isDirty(draft, current.template)
    );
  };

  const handleSelect = (key: string) => {
    if (key === selectedKey) return;
    if (hasUnsavedEdits()) setPendingKey(key);
    else open(key);
  };

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    if (await createCampaign(name)) {
      setCreateOpen(false);
      setNewName("");
    }
  };

  if (loadingList && templates.length === 0) {
    return <Skeleton className="h-[70svh] w-full" />;
  }

  return (
    <>
      <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
        <Card className="h-fit py-4">
          <CardContent className="px-2">
            <TemplateList
              templates={templates}
              selectedKey={selectedKey}
              onSelect={handleSelect}
              onCreate={() => {
                setDiscardOnCreate(hasUnsavedEdits());
                setCreateOpen(true);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              className="mt-5 w-full"
              onClick={() => setHistoryOpen(true)}
            >
              <IconHistory className="size-4" />
              Send history
            </Button>
          </CardContent>
        </Card>
        <Card className="py-4">
          <CardContent className="px-4">
            <TemplateEditor key={selectedKey ?? ""} />
          </CardContent>
        </Card>
      </div>

      <SendHistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} />

      <AlertDialog
        open={pendingKey !== null}
        onOpenChange={(o) => !o && setPendingKey(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your edits to this email haven't been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingKey) open(pendingKey);
                setPendingKey(null);
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New email</DialogTitle>
            <DialogDescription>
              Starts from the standard layout.
              {discardOnCreate &&
                " Your unsaved edits to the open email will be discarded."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              handleCreate();
            }}
          >
            <Label htmlFor="new-email-name">Name</Label>
            <Input
              id="new-email-name"
              value={newName}
              maxLength={100}
              placeholder="RSVP reminder"
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!newName.trim() || saving} onClick={handleCreate}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
