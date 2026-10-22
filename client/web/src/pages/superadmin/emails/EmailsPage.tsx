import { IconHistory, IconInbox } from "@tabler/icons-react";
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
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";

import { SendHistoryDialog } from "./components/SendHistoryDialog";
import { TemplateEditor } from "./components/TemplateEditor";
import { TemplateList } from "./components/TemplateList";
import { useSenderDefaults } from "./hooks/useSenderDefaults";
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
  const senderDefaults = useSenderDefaults();
  const theme = useTheme();
  const [listOpen, setListOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<number | undefined>(undefined);
  const { open: navOpen, setOpen: setNavOpen } = useSidebar();
  // Reopens the portal sidebar that pinning the list closed.
  const restoreNav = useRef<(() => void) | null>(null);
  const selectAbort = useRef<AbortController | null>(null);

  useEffect(() => () => restoreNav.current?.(), []);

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

  // Hover the toggle to peek at the list in a card; click it to pin the list.
  const showPeek = () => {
    window.clearTimeout(peekTimer.current);
    if (!listOpen) setPeek(true);
  };
  const hidePeek = () => {
    peekTimer.current = window.setTimeout(() => setPeek(false), 150);
  };

  // The portal sidebar's tone class (layouts/PortalSidebar.tsx) gives the list
  // its background, hover and selected colours.
  const sidebarTone =
    theme === "dark" ? "hacker-zero-sidebar" : "admin-sidebar";

  // Pinning the list makes room by closing the portal sidebar; unpinning, or
  // leaving the page, opens it again if it was open before.
  const toggleList = () => {
    if (listOpen) {
      restoreNav.current?.();
      restoreNav.current = null;
    } else if (navOpen) {
      setNavOpen(false);
      restoreNav.current = () => setNavOpen(true);
    }
    setListOpen(!listOpen);
    setPeek(false);
  };

  const list = (
    <>
      <TemplateList
        templates={templates}
        selectedKey={selectedKey}
        onSelect={(key) => {
          setPeek(false);
          handleSelect(key);
        }}
        onCreate={() => {
          setPeek(false);
          setDiscardOnCreate(hasUnsavedEdits());
          setCreateOpen(true);
        }}
      />
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => {
                setPeek(false);
                setHistoryOpen(true);
              }}
            >
              <IconHistory strokeWidth={1.5} />
              <span>Send history</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    </>
  );

  if (loadingList && templates.length === 0) {
    return <Skeleton className="h-[70svh] w-full" />;
  }

  return (
    <>
      {/* Full bleed like the grading page: sections split by borders. */}
      <div className="-m-4 flex h-[calc(100%+2rem)] min-h-0">
        {listOpen && (
          <aside
            className={cn(
              sidebarTone,
              "w-56 shrink-0 overflow-auto border-r bg-sidebar",
            )}
          >
            {list}
          </aside>
        )}
        <div className="min-w-0 flex-1 overflow-auto">
          <TemplateEditor
            key={selectedKey ?? ""}
            senderDefaults={senderDefaults}
            leading={
              <Popover open={peek} onOpenChange={setPeek}>
                <PopoverAnchor asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={listOpen ? "Hide emails" : "Show emails"}
                    aria-expanded={listOpen}
                    onMouseEnter={showPeek}
                    onMouseLeave={hidePeek}
                    onClick={toggleList}
                  >
                    <IconInbox className="size-4" />
                  </Button>
                </PopoverAnchor>
                <PopoverContent
                  align="start"
                  className={cn(
                    sidebarTone,
                    "max-h-[70svh] w-56 overflow-auto bg-sidebar p-0",
                  )}
                  onOpenAutoFocus={(e) => e.preventDefault()}
                  onMouseEnter={showPeek}
                  onMouseLeave={hidePeek}
                >
                  {list}
                </PopoverContent>
              </Popover>
            }
          />
        </div>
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
