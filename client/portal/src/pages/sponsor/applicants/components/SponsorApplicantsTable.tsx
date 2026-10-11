import { IconArrowsMaximize, IconFileText } from "@tabler/icons-react";
import { memo } from "react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatResponseValue } from "@/shared/lib/schema-utils";
import type { ApplicationSchemaField } from "@/types";

import type { SponsorApplicant } from "../types";
import { applicantName } from "../utils";

function cellValue(value: unknown, field: ApplicationSchemaField): string {
  if (value === null || value === undefined || value === "") return "-";
  return formatResponseValue(value, field);
}

interface SponsorApplicantsTableProps {
  applicants: SponsorApplicant[];
  fields: ApplicationSchemaField[];
  loading: boolean;
  selectedId: string | null;
  onSelectApplicant: (id: string) => void;
}

export const SponsorApplicantsTable = memo(function SponsorApplicantsTable({
  applicants,
  fields,
  loading,
  selectedId,
  onSelectApplicant,
}: SponsorApplicantsTableProps) {
  const columnCount = 4 + fields.length;

  return (
    <div className="relative overflow-auto h-full p-6 pt-0">
      {loading && (
        <div className="absolute inset-0 bg-background/50 z-10 animate-pulse" />
      )}
      <Table className="border-collapse table-fixed min-w-[900px] [&_th]:border-r [&_th]:border-border [&_td]:border-r [&_td]:border-border [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0 [&_th]:overflow-hidden [&_th]:text-ellipsis [&_td]:overflow-hidden [&_td]:text-ellipsis">
        <TableHeader className="sticky top-0 bg-card z-10">
          <TableRow>
            <TableHead className="w-48">Name</TableHead>
            <TableHead className="w-56">Email</TableHead>
            <TableHead className="w-28">Checked in</TableHead>
            <TableHead className="w-20">Resume</TableHead>
            {fields.map((field) => (
              <TableHead key={field.id} className="w-44" title={field.label}>
                {field.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {applicants.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columnCount}
                className="text-center text-muted-foreground"
              >
                No applicants found
              </TableCell>
            </TableRow>
          ) : (
            applicants.map((applicant) => {
              const name = applicantName(applicant);
              return (
                <TableRow
                  key={applicant.id}
                  data-state={
                    selectedId === applicant.id ? "selected" : undefined
                  }
                  onClick={() => onSelectApplicant(applicant.id)}
                  className="group cursor-pointer hover:bg-muted [&>td]:py-3"
                >
                  <TableCell className="relative" title={name}>
                    {name}
                    <span className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-md p-1 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                      <IconArrowsMaximize className="h-4 w-4 text-muted-foreground" />
                    </span>
                  </TableCell>
                  <TableCell title={applicant.email}>
                    {applicant.email}
                  </TableCell>
                  <TableCell>
                    {applicant.checked_in ? (
                      "Yes"
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {applicant.has_resume ? (
                      <IconFileText
                        aria-label="Has resume"
                        className="size-4 text-muted-foreground"
                      />
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  {fields.map((field) => {
                    const value = cellValue(
                      applicant.responses[field.id],
                      field,
                    );
                    return (
                      <TableCell key={field.id} title={value}>
                        {value}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
});
