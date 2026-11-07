import { IconId, IconUsers } from "@tabler/icons-react";
import { useMemo } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatClock,
  formatWhen,
  type HardwareItem,
  type HardwareRequest,
  hardwareStage,
  memberName,
  STAGE_LABELS,
  teamLabel,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";
import type { ApplicationSchemaField } from "@/types";

import { availableFor, formatAnswer, STAGE_BADGES } from "../utils";
import type { RequestAction } from "./RequestActionDialogs";

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

interface RequestDetailProps {
  request: HardwareRequest;
  items: HardwareItem[];
  schema: ApplicationSchemaField[];
  onAction: (action: RequestAction) => void;
}

export function RequestDetail({
  request,
  items,
  schema,
  onAction,
}: RequestDetailProps) {
  const stage = hardwareStage(request);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const deciding =
    stage === "pending" || stage === "held" || stage === "expired";
  const answered = schema.filter((f) => f.id in request.responses);
  const licenseHolder = request.members.find(
    (m) => m.user_id === request.license_user_id,
  );
  const needsTeamLicenses = request.lines.some((l) => l.requires_team_licenses);

  const timeline: [string, string | null | undefined, string?][] = [
    ["Requested", request.created_at],
    [
      request.status === "rejected" ? "Rejected" : "Approved",
      request.status === "cancelled" ? null : request.decided_at,
      request.decided_by_email,
    ],
    [
      stage === "expired" ? "Hold lapsed" : "Pick up by",
      request.status === "approved" ? request.pickup_by : null,
    ],
    ["Checked out", request.checked_out_at, request.checked_out_by_email],
    ["License handed back", request.license_returned_at],
    [
      request.status === "cancelled" ? "Cancelled" : "Closed",
      request.status === "cancelled" ? request.updated_at : request.returned_at,
    ],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Badge className={STAGE_BADGES[stage]}>{STAGE_LABELS[stage]}</Badge>
          <h2 className="mt-2 text-lg font-medium">
            {teamLabel(request)}
            {!request.team_name &&
              request.members.length > 1 &&
              ` and ${request.members.length - 1} more`}
          </h2>
          {stage === "held" && request.pickup_by && (
            <p className="text-sm text-muted-foreground">
              Held until {formatClock(request.pickup_by)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {stage === "pending" && (
            <>
              <Button variant="outline" onClick={() => onAction("reject")}>
                Reject
              </Button>
              <Button onClick={() => onAction("approve")}>Approve</Button>
            </>
          )}
          {(stage === "held" || stage === "expired") && (
            <>
              <Button variant="outline" onClick={() => onAction("reject")}>
                Release hold
              </Button>
              <Button variant="outline" onClick={() => onAction("approve")}>
                {stage === "expired" ? "Approve again" : "Change hold"}
              </Button>
              <Button onClick={() => onAction("checkout")}>Check out</Button>
            </>
          )}
          {stage === "out" && (
            <Button onClick={() => onAction("return")}>Record return</Button>
          )}
        </div>
      </div>

      <Section title="Team">
        {needsTeamLicenses && !request.checked_out_at && (
          <p className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <IconUsers className="size-4 shrink-0" />
            Some of this hardware needs every teammate&apos;s driver&apos;s
            license at pickup, so all {request.members.length} must come.
          </p>
        )}
        <ul className="space-y-2">
          {request.members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3">
              <Avatar className="size-10">
                {m.photo_url && <AvatarImage src={m.photo_url} alt="" />}
                <AvatarFallback>
                  {memberName(m).slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{memberName(m)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {m.email}
                </p>
              </div>
              {m.user_id === request.license_user_id && (
                <Badge variant="outline" className="gap-1">
                  <IconId className="size-3" />
                  License
                  {request.license_slot ? ` · ${request.license_slot}` : ""}
                </Badge>
              )}
              {m.license_collected_at && (
                <Badge variant="outline" className="gap-1">
                  <IconId className="size-3" />
                  {m.license_returned_at ? "License returned" : "License"}
                  {!m.license_returned_at && m.license_slot
                    ? ` · ${m.license_slot}`
                    : ""}
                </Badge>
              )}
              <Badge variant={m.checked_in ? "secondary" : "outline"}>
                {m.checked_in ? "Checked in" : "Not checked in"}
              </Badge>
            </li>
          ))}
        </ul>
        {licenseHolder && request.license_returned_at && (
          <p className="text-xs text-muted-foreground">
            {memberName(licenseHolder)}&apos;s license was handed back{" "}
            {formatWhen(request.license_returned_at)}.
          </p>
        )}
      </Section>

      <Section title="Hardware">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Asked</TableHead>
              <TableHead className="text-right">Approved</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Back</TableHead>
              {deciding && (
                <TableHead className="text-right">Free now</TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {request.lines.map((line) => {
              const free = availableFor(byId.get(line.item_id), request);
              return (
                <TableRow key={line.item_id}>
                  <TableCell>
                    {line.name}
                    {line.consumable && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        consumable
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.requested || "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.approved || "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.checked_out || "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.consumable ? "—" : line.returned || "—"}
                  </TableCell>
                  {deciding && (
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        free < line.requested && "text-red-600",
                      )}
                    >
                      {free}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      {answered.length > 0 && (
        <Section title="Answers">
          <dl className="space-y-3">
            {answered.map((field) => (
              <div key={field.id}>
                <dt className="text-xs text-muted-foreground">{field.label}</dt>
                <dd className="text-sm whitespace-pre-line">
                  {formatAnswer(request.responses[field.id])}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <Section title="Timeline">
        <ol className="space-y-1.5 text-sm">
          {timeline
            .filter(([, at]) => at)
            .map(([label, at, by]) => (
              <li key={label} className="flex justify-between gap-4">
                <span>
                  {label}
                  {by && (
                    <span className="text-muted-foreground"> by {by}</span>
                  )}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatWhen(at!)}
                </span>
              </li>
            ))}
        </ol>
      </Section>

      {(request.decision_note ||
        request.checkout_notes ||
        request.return_notes) && (
        <Section title="Notes">
          {[
            ["To the team", request.decision_note],
            ["At checkout", request.checkout_notes],
            ["At return", request.return_notes],
          ]
            .filter(([, text]) => text)
            .map(([label, text]) => (
              <p key={label} className="text-sm whitespace-pre-line">
                <span className="text-muted-foreground">{label}: </span>
                {text}
              </p>
            ))}
        </Section>
      )}
    </div>
  );
}
