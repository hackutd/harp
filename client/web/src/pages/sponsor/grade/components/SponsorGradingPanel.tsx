import {
  IconEye,
  IconEyeCheck,
  IconPlayerTrackNext,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { memo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  SectionHeader,
  useTabToFocusNotes,
} from "@/pages/admin/_shared/grading";
import { cn } from "@/shared/lib/utils";

import type {
  SponsorApplicant,
  SponsorApplicantNote,
} from "../../applicants/types";

const MAX_NOTE_LENGTH = 5000;

// Chosen states take a soft background tint, keeping the resting border, so
// they read at a glance without a heavy block of colour. Viewed uses the site
// blue; Starred echoes the amber star.
const VIEWED_SELECTED =
  "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary";
const STARRED_SELECTED = "bg-amber-500/10 hover:bg-amber-500/15";

interface SponsorGradingPanelProps {
  applicant: SponsorApplicant;
  /** False for a super admin preview, which has no team to write for. */
  canUseTeam: boolean;
  notes: SponsorApplicantNote[];
  notesLoading: boolean;
  /** The signed-in recruiter's saved note, if any. */
  myNote: SponsorApplicantNote | undefined;
  saving: boolean;
  onToggleStar: () => void;
  onToggleViewed: () => void;
  onViewedAndNext: () => void;
  onSaveNote: (notes: string) => void;
}

/**
 * The sponsor's grading controls, laid out like a reviewer's voting panel:
 * viewed, star, the recruiter's own note, then the team's notes. Mount with
 * key={applicant.id} so the note draft resets between people.
 */
export const SponsorGradingPanel = memo(function SponsorGradingPanel({
  applicant,
  canUseTeam,
  notes,
  notesLoading,
  myNote,
  saving,
  onToggleStar,
  onToggleViewed,
  onViewedAndNext,
  onSaveNote,
}: SponsorGradingPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  useTabToFocusNotes(panelRef, notesRef, canUseTeam && !saving);

  const [draft, setDraft] = useState(myNote?.notes ?? "");
  const teamNotes = notes.filter((n) => n.author_id !== myNote?.author_id);
  const draftUnchanged = draft === (myNote?.notes ?? "");

  return (
    <div ref={panelRef} className="divide-y">
      <section aria-label="Viewed">
        <SectionHeader
          title="Viewed"
          aside={applicant.viewed ? "Your team has seen this" : "Not yet"}
          ruled
        />
        <div className="space-y-3 px-5 py-5">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              aria-pressed={applicant.viewed}
              className={cn(
                "w-full cursor-pointer font-normal shadow-none disabled:cursor-not-allowed",
                applicant.viewed && VIEWED_SELECTED,
              )}
              disabled={!canUseTeam}
              onClick={onToggleViewed}
            >
              {applicant.viewed ? (
                <IconEyeCheck className="h-4 w-4" />
              ) : (
                <IconEye className="h-4 w-4" />
              )}
              {applicant.viewed ? "Viewed" : "Mark viewed"}
              <kbd className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ⌘K
              </kbd>
            </Button>
            <Button
              variant="outline"
              className="w-full cursor-pointer font-normal shadow-none disabled:cursor-not-allowed"
              disabled={!canUseTeam}
              onClick={onViewedAndNext}
            >
              <IconPlayerTrackNext className="h-4 w-4" />
              Viewed, next
              <kbd className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ⌘L
              </kbd>
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Everyone at your company sees the same marks, so you can split the
            list between you.
          </p>
        </div>
      </section>

      <section aria-label="Starred">
        <SectionHeader
          title="Starred"
          aside={applicant.starred ? "Starred" : undefined}
          ruled
        />
        <div className="px-5 py-5">
          <Button
            variant="outline"
            aria-pressed={applicant.starred}
            className={cn(
              "w-full cursor-pointer font-normal shadow-none disabled:cursor-not-allowed",
              applicant.starred && STARRED_SELECTED,
            )}
            disabled={!canUseTeam}
            onClick={onToggleStar}
          >
            {applicant.starred ? (
              <IconStarFilled className="h-4 w-4 text-amber-500" />
            ) : (
              <IconStar className="h-4 w-4" />
            )}
            {applicant.starred ? "Starred for your team" : "Star"}
            <kbd className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ⌘J
            </kbd>
          </Button>
        </div>
      </section>

      <section aria-label="Your notes">
        <SectionHeader
          title="Your notes"
          aside={canUseTeam ? "Your team sees this" : "Read-only in preview"}
          ruled
        />
        <div className="space-y-3 px-5 py-5">
          <Textarea
            ref={notesRef}
            aria-label="Your notes"
            placeholder="Press Tab to write notes..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="resize-none bg-background"
            rows={4}
            maxLength={MAX_NOTE_LENGTH}
            disabled={!canUseTeam || notesLoading || saving}
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              disabled={!canUseTeam || notesLoading || saving || draftUnchanged}
              loading={saving}
              onClick={() => onSaveNote(draft)}
            >
              {draft.trim() || !myNote ? "Save note" : "Remove note"}
            </Button>
          </div>
        </div>
      </section>

      <section aria-label="Team notes">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <h3 className="text-[11px] font-normal uppercase tracking-wider text-foreground">
            Team notes
          </h3>
          {!notesLoading && teamNotes.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {teamNotes.length}
            </span>
          )}
        </div>
        {notesLoading ? (
          <p className="px-5 py-4 text-xs text-muted-foreground">
            Loading notes...
          </p>
        ) : teamNotes.length > 0 ? (
          <ul className="divide-y border-b">
            {teamNotes.map((note) => (
              <li key={note.author_id} className="px-5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-xs text-muted-foreground">
                    {note.author_email}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {new Date(note.updated_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
                  {note.notes}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-xs text-muted-foreground">
            No one else on your team has written a note yet
          </p>
        )}
      </section>
    </div>
  );
});
