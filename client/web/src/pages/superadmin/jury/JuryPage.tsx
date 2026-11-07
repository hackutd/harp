import { IconAlertTriangle, IconUpload } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";

import type { JuryImportResult, JuryReport } from "./api";
import { fetchJury, importJury } from "./api";

function Stats({ report }: { report: JuryReport }) {
  const stats = [
    ["Tables", report.tables],
    ["People", report.people],
    ["On Harp", report.matched],
  ] as const;
  return (
    <div className="grid grid-cols-3 gap-3">
      {stats.map(([label, value]) => (
        <div key={label} className="rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-2xl font-light tabular-nums">
            {value.toLocaleString()}
          </p>
        </div>
      ))}
    </div>
  );
}

/** The rows whose email has no Harp account. */
function Unmatched({ report }: { report: JuryReport }) {
  if (report.unmatched.length === 0) return null;
  const people = new Set(report.unmatched.map((r) => r.email)).size;
  return (
    <Alert>
      <IconAlertTriangle />
      <AlertDescription>
        <p>
          {people.toLocaleString()}{" "}
          {people === 1 ? "person isn't" : "people aren't"} on Harp. They still
          get the email, but can&apos;t see their table on Harp.
        </p>
        <ul className="mt-2 max-h-56 w-full divide-y overflow-y-auto rounded-md border text-xs">
          {report.unmatched.map((r) => (
            <li
              key={`${r.email}-${r.table}`}
              className="flex items-center gap-3 px-3 py-1.5"
            >
              <span className="w-12 shrink-0 tabular-nums">
                Table {r.table}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {r.name || r.email}
              </span>
              <span className="min-w-0 truncate text-muted-foreground">
                {r.email}
              </span>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

export default function JuryPage() {
  const [report, setReport] = useState<JuryReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<{
    csv: string;
    fileName: string;
    result: JuryImportResult;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchJury(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) setReport(res.data.report);
      else errorAlert(res);
    });
    return () => controller.abort();
  }, []);

  const check = async (file: File | undefined) => {
    if (!file) return;
    setChecking(true);
    const csv = await file.text();
    const res = await importJury(csv, true);
    setChecking(false);
    if (res.status === 200 && res.data) {
      setPreview({ csv, fileName: file.name, result: res.data });
    } else {
      errorAlert(res);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setImporting(true);
    const res = await importJury(preview.csv, false);
    setImporting(false);
    if (res.status === 200 && res.data) {
      const n = res.data.to_notify;
      toast.success(
        n > 0
          ? `Imported. Emailing ${n.toLocaleString()} ${n === 1 ? "person" : "people"}; follow it on the Emails page.`
          : "Imported. Nobody's table changed, so nobody was emailed.",
      );
      setReport(res.data.report);
      setPreview(null);
    } else {
      errorAlert(res);
    }
  };

  const toNotify = preview?.result.to_notify ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-light tracking-tight">Jury</h1>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            void check(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button loading={checking} onClick={() => fileRef.current?.click()}>
          <IconUpload className="size-4" />
          Upload CSV
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Judging tables</CardTitle>
          <CardDescription>
            Upload the participants CSV from the jury. Everyone in it is emailed
            their table number. People with a Harp account also get a
            notification and see their table on their home page. Uploading again
            replaces the list and only emails people whose table is new or
            changed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {report ? (
            <>
              <Stats report={report} />
              <Unmatched report={report} />
            </>
          ) : (
            <Skeleton className="h-20" />
          )}
        </CardContent>
      </Card>

      {preview && (
        <Dialog open onOpenChange={(open) => !open && setPreview(null)}>
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>Import {preview.fileName}?</DialogTitle>
              <DialogDescription>
                {toNotify > 0
                  ? `${toNotify.toLocaleString()} ${toNotify === 1 ? "person has" : "people have"} a new or changed table and will be emailed now.`
                  : "Nobody's table is new or changed, so nobody will be emailed."}
                {preview.result.removed > 0 &&
                  ` ${preview.result.removed.toLocaleString()} ${preview.result.removed === 1 ? "seat" : "seats"} from the last upload will be removed.`}
              </DialogDescription>
            </DialogHeader>
            <div className="min-w-0 space-y-3">
              <Stats report={preview.result.report} />
              <Unmatched report={preview.result.report} />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setPreview(null)}
                disabled={importing}
              >
                Cancel
              </Button>
              <Button loading={importing} onClick={() => void confirm()}>
                {toNotify > 0
                  ? `Import and email ${toNotify.toLocaleString()}`
                  : "Import"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
