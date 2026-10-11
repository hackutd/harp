import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorAlert } from "@/shared/lib/api";
import { useUserStore } from "@/shared/stores";

import { fetchSponsorNotes, saveSponsorNote } from "../api";
import type { SponsorApplicantNote } from "../types";

const MAX_NOTE_LENGTH = 5000;

interface SponsorNotesSectionProps {
  applicantId: string;
}

/**
 * Notes like a grader's: each recruiter keeps one note per applicant, and the
 * whole sponsor team reads them. Mount with key={applicantId} so the draft
 * resets between people.
 */
export function SponsorNotesSection({ applicantId }: SponsorNotesSectionProps) {
  const userId = useUserStore((s) => s.user?.id);
  const [notes, setNotes] = useState<SponsorApplicantNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const mine = notes.find((n) => n.author_id === userId);
  const team = notes.filter((n) => n.author_id !== userId);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const res = await fetchSponsorNotes(applicantId, controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setNotes(res.data.notes);
        setDraft(
          res.data.notes.find((n) => n.author_id === userId)?.notes ?? "",
        );
      } else {
        errorAlert(res);
      }
      setLoading(false);
    })();
    return () => controller.abort();
  }, [applicantId, userId]);

  const handleSave = async () => {
    setSaving(true);
    const res = await saveSponsorNote(applicantId, draft);
    setSaving(false);
    if (res.status === 200 && res.data) {
      setNotes(res.data.notes);
      toast.success(draft.trim() ? "Note saved" : "Note removed");
    } else {
      errorAlert(res);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <label
          htmlFor="sponsor-note"
          className="mb-2 block text-sm font-semibold"
        >
          Your note
        </label>
        <Textarea
          id="sponsor-note"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={loading}
          maxLength={MAX_NOTE_LENGTH}
          rows={4}
          placeholder="What stood out? Your team sees this."
        />
        <div className="mt-2 flex justify-end">
          <Button
            size="sm"
            onClick={handleSave}
            disabled={loading || saving || draft === (mine?.notes ?? "")}
          >
            {saving ? "Saving..." : "Save note"}
          </Button>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold">Team notes</h4>
          {team.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {team.length}
            </span>
          )}
        </div>
        {loading ? (
          <p className="mt-2 text-xs text-muted-foreground">Loading notes...</p>
        ) : team.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            No one else on your team has written a note yet
          </p>
        ) : (
          <ul className="mt-1 divide-y">
            {team.map((note) => (
              <li key={note.author_id} className="py-3">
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
        )}
      </div>
    </div>
  );
}
