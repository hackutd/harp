import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";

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
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Printer } from "@/shared/lib/prints";

import { usePrintsStore } from "../store";

/**
 * A printer's name, saved when the field loses focus. Keyed by the saved name,
 * so a rename from elsewhere re-seeds it.
 */
function NameCell({ printer }: { printer: Printer }) {
  const savePrinter = usePrintsStore((s) => s.savePrinter);
  const [name, setName] = useState(printer.name);

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === printer.name) return setName(printer.name);
    void savePrinter(printer.id, {
      name: trimmed,
      offline: printer.offline,
      display_order: printer.display_order,
    });
  };

  return (
    <Input
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      maxLength={60}
      aria-label="Printer name"
      className="h-9 max-w-64"
    />
  );
}

/** Add, rename, take offline or remove the desk's printers. */
export function PrintersTab() {
  const printers = usePrintsStore((s) => s.printers);
  const printing = usePrintsStore((s) => s.printing);
  const saving = usePrintsStore((s) => s.saving);
  const { fetchJobs, savePrinter, removePrinter } = usePrintsStore.getState();
  const [newName, setNewName] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetchJobs(controller.signal, true);
    return () => controller.abort();
  }, [fetchJobs]);

  const busy = new Set(printing.map((j) => j.printer_id));

  const add = async () => {
    const name = newName.trim() || `Printer ${printers.length + 1}`;
    const order = Math.max(0, ...printers.map((p) => p.display_order)) + 1;
    if (
      await savePrinter(null, { name, offline: false, display_order: order })
    ) {
      setNewName("");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Card className="flex shrink-0 flex-row items-center gap-2 p-4">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void add()}
          placeholder={`Printer ${printers.length + 1}`}
          maxLength={60}
          aria-label="New printer name"
          className="h-9 max-w-64"
        />
        <Button size="sm" loading={saving} onClick={() => void add()}>
          <IconPlus className="size-4" />
          Add printer
        </Button>
      </Card>

      <Card className="min-h-0 overflow-y-auto py-0">
        {printers.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            No printers yet. Add one for each machine at the desk.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Online</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {printers.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <NameCell key={p.name} printer={p} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {busy.has(p.id)
                      ? "Printing"
                      : p.offline
                        ? "Offline"
                        : "Idle"}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={!p.offline}
                      onCheckedChange={(online) =>
                        void savePrinter(p.id, {
                          name: p.name,
                          offline: !online,
                          display_order: p.display_order,
                        })
                      }
                      aria-label={`${p.name} online`}
                    />
                  </TableCell>
                  <TableCell>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={busy.has(p.id)}
                          aria-label={`Remove ${p.name}`}
                        >
                          <IconTrash className="size-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Remove {p.name}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Prints it ran keep their history. To pause it for a
                            while, switch it offline instead.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => void removePrinter(p.id)}
                          >
                            Remove
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
