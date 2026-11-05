import { IconDeviceFloppy, IconRotate } from "@tabler/icons-react";
import { type ReactNode, useEffect } from "react";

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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ApplicationPreview } from "@/pages/superadmin/application/components/ApplicationPreview";
import { SchemaEditor } from "@/pages/superadmin/application/components/SchemaEditor";
import type { SchemaStore } from "@/pages/superadmin/application/createSchemaStore";

interface FormSchemaTabProps {
  store: SchemaStore;
  /** The switch that opens the form to hackers; omit for a form without one. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  openLabel?: string;
  openDescription?: string;
  /** The built-in part of the form the preview stands in for. */
  systemBlock?: "hardware_request" | "print_request";
  editorDescription: string;
  saveTitle: string;
  /** Anything else the form needs set, under the switch. */
  children?: ReactNode;
}

/**
 * Super admins only: a desk's request form, with its preview, its editor and
 * the switch that opens it. Hardware, 3D prints and sponsor codes use it.
 */
export function FormSchemaTab({
  store: useFormStore,
  open,
  onOpenChange,
  openLabel,
  openDescription,
  systemBlock,
  editorDescription,
  saveTitle,
  children,
}: FormSchemaTabProps) {
  const {
    fields,
    sections,
    loading,
    saving,
    dirty,
    fetchSchema,
    saveSchema,
    discardChanges,
  } = useFormStore();

  useEffect(() => {
    const controller = new AbortController();
    void fetchSchema(controller.signal);
    return () => controller.abort();
  }, [fetchSchema]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {onOpenChange && (
        <Card className="shrink-0 py-0">
          <CardContent className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="text-sm font-medium">{openLabel}</p>
              <p className="text-sm text-muted-foreground">{openDescription}</p>
            </div>
            <Switch
              checked={open}
              onCheckedChange={onOpenChange}
              aria-label={openLabel}
            />
          </CardContent>
        </Card>
      )}

      {children}

      <div className="flex min-h-0 flex-1">
        <Card className="flex h-full w-1/2 flex-col overflow-hidden rounded-r-none">
          <CardHeader className="shrink-0 border-b px-6 pb-2!">
            <CardDescription className="font-semibold text-foreground">
              Request form preview
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 overflow-auto p-0">
            <ApplicationPreview
              fields={fields}
              sections={sections}
              systemBlock={systemBlock}
            />
          </CardContent>
        </Card>

        <Card className="flex h-full w-1/2 flex-col overflow-hidden rounded-l-none border-l-0">
          <CardHeader className="shrink-0 border-b px-6 pb-2!">
            <CardDescription className="font-semibold text-foreground">
              Request form questions
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 overflow-auto p-6">
            {loading ? (
              <div className="space-y-3 py-2">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-lg" />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <SchemaEditor
                  store={useFormStore}
                  description={editorDescription}
                />

                <div className="sticky bottom-0 flex items-center gap-2 border-t bg-background pt-3">
                  <Button
                    variant="outline"
                    disabled={!dirty || saving}
                    onClick={discardChanges}
                  >
                    <IconRotate className="size-4" />
                    Discard
                  </Button>
                  {dirty && <Badge variant="secondary">Unsaved changes</Badge>}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        loading={saving}
                        disabled={!dirty}
                        className="ml-auto"
                      >
                        {!saving && <IconDeviceFloppy className="size-4" />}
                        Save form
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{saveTitle}</AlertDialogTitle>
                        <AlertDialogDescription>
                          Every request sent from now on uses these questions.
                          Answers already given stay on their requests.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={saveSchema}>
                          Save
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
