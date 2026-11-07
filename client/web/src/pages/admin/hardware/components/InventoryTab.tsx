import {
  IconEyeOff,
  IconPlus,
  IconTrash,
  IconUsers,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  categoryIcon,
  groupByCategory,
  type HardwareItem,
} from "@/shared/lib/hardware";

import { useHardwareStore } from "../store";
import type { HardwareItemPayload } from "../types";
import { summarizeInventory } from "../utils";
import { ItemFormDialog } from "./ItemFormDialog";

function Count({ value, muted }: { value: number; muted?: boolean }) {
  return (
    <span
      className={
        value === 0 || muted
          ? "text-muted-foreground tabular-nums"
          : "tabular-nums"
      }
    >
      {value}
    </span>
  );
}

export function InventoryTab() {
  const items = useHardwareStore((s) => s.items);
  const loading = useHardwareStore((s) => s.itemsLoading);
  const saving = useHardwareStore((s) => s.saving);
  const saveItem = useHardwareStore((s) => s.saveItem);
  const deleteItem = useHardwareStore((s) => s.deleteItem);
  const uploadPhoto = useHardwareStore((s) => s.uploadPhoto);
  const removePhoto = useHardwareStore((s) => s.removePhoto);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HardwareItem | null>(null);
  const [deleting, setDeleting] = useState<HardwareItem | null>(null);

  const summary = useMemo(() => summarizeInventory(items), [items]);
  const groups = useMemo(() => groupByCategory(items), [items]);
  const categories = groups.map(([c]) => c);

  const openForm = (item: HardwareItem | null) => {
    setEditing(item);
    setFormOpen(true);
  };

  // Saved first so a new item has an id to hang its photo on.
  const handleSubmit = async (
    payload: HardwareItemPayload,
    photo: File | null,
    dropPhoto: boolean,
  ) => {
    const id = await saveItem(editing?.id ?? null, payload);
    if (!id) return;
    setFormOpen(false);
    toast.success(editing ? "Item saved" : "Item added");
    if (photo) await uploadPhoto(id, photo);
    else if (dropPhoto) await removePhoto(id);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    if (await deleteItem(deleting.id)) toast.success("Item deleted");
    setDeleting(null);
  };

  const tiles: [string, number, string][] = [
    ["Available", summary.available, `of ${summary.units} units`],
    ["Held for pickup", summary.held, "approved, not picked up"],
    ["Checked out", summary.out, "lent and not back yet"],
    ["Items", summary.items, "kinds of hardware"],
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value, hint]) => (
          <Card key={label} className="py-0">
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-light tabular-nums">{value}</p>
              <p className="text-xs text-muted-foreground">{hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden py-0">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Held is approved for a team that hasn&apos;t picked up yet; out is
            lent and not back. Holds lapse an hour after approval.
          </p>
          <Button size="sm" onClick={() => openForm(null)}>
            <IconPlus className="size-4" />
            Add item
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <div className="space-y-2 p-4">
              {[...Array(6)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No hardware yet. Add the first item to open the catalog.
            </p>
          ) : (
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="pl-4">Item</TableHead>
                  <TableHead className="w-20 text-right">Total</TableHead>
                  <TableHead className="w-24 text-right">Available</TableHead>
                  <TableHead className="w-20 text-right">Held</TableHead>
                  <TableHead className="w-20 text-right">Out</TableHead>
                  <TableHead
                    className="w-28 text-right"
                    title="Consumables handed out, and lent units never returned"
                  >
                    Given / missing
                  </TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map(([category, groupItems]) => {
                  const Icon = categoryIcon(category);
                  return [
                    <TableRow key={category} className="hover:bg-transparent">
                      <TableCell
                        colSpan={7}
                        className="bg-muted/40 py-2 pl-4 text-xs font-medium text-muted-foreground"
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="size-4" />
                          {category}
                        </span>
                      </TableCell>
                    </TableRow>,
                    ...groupItems.map((item) => (
                      <TableRow
                        key={item.id}
                        className="cursor-pointer"
                        onClick={() => openForm(item)}
                      >
                        <TableCell className="pl-4">
                          <div className="flex items-center gap-3">
                            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/40">
                              {item.photo_url ? (
                                <img
                                  src={item.photo_url}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : (
                                <Icon className="size-4 text-muted-foreground" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-medium">{item.name}</span>
                                {item.consumable && (
                                  <Badge variant="secondary">Consumable</Badge>
                                )}
                                {item.requires_team_licenses && (
                                  <Badge variant="outline" className="gap-1">
                                    <IconUsers className="size-3" />
                                    Team licenses
                                  </Badge>
                                )}
                                {item.hidden && (
                                  <Badge variant="outline" className="gap-1">
                                    <IconEyeOff className="size-3" />
                                    Hidden
                                  </Badge>
                                )}
                              </div>
                              <p className="line-clamp-1 text-xs text-muted-foreground">
                                {[item.part_number, item.description]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Count value={item.quantity} />
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <Count value={item.available} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Count value={item.held} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Count value={item.out} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Count value={item.given} /> /{" "}
                          <Count value={item.missing} />
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-red-500"
                            aria-label={`Delete ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleting(item);
                            }}
                          >
                            <IconTrash className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    )),
                  ];
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </Card>

      <ItemFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        item={editing}
        categories={categories}
        saving={saving}
        onSubmit={handleSubmit}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This can&apos;t be undone. The item also comes off every closed
              request that named it, and a closed request with nothing else on
              it is deleted. Items on a pending, held or checked-out request
              can&apos;t be deleted until it closes; hide them instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
