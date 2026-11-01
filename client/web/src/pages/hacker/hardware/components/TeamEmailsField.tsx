import { IconX } from "@tabler/icons-react";

import { Input } from "@/components/ui/input";

import type { useTeamEmails } from "../useTeamEmails";

interface TeamEmailsFieldProps {
  team: ReturnType<typeof useTeamEmails>;
  userEmail: string;
  description: string;
  /** Teammates from the last request or print, offered while none are added. */
  suggested?: string[];
}

export function TeamEmailsField({
  team,
  userEmail,
  description,
  suggested = [],
}: TeamEmailsFieldProps) {
  return (
    <section>
      <h3 className="text-sm font-medium text-ink/65">Your team</h3>
      <p className="mt-1 text-xs font-light text-ink/55">{description}</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        <li className="rounded-full bg-ink/5 px-3 py-1.5 text-sm font-light text-ink">
          {userEmail} (you)
        </li>
        {team.teammates.map((email) => (
          <li
            key={email}
            className="flex items-center gap-1 rounded-full border border-ink/15 py-1 pr-1 pl-3 text-sm font-light text-ink"
          >
            {email}
            <button
              type="button"
              onClick={() =>
                team.setTeammates(team.teammates.filter((t) => t !== email))
              }
              aria-label={`Remove ${email}`}
              className="flex size-7 items-center justify-center rounded-full text-ink/65 hover:bg-surface-2 hover:text-ink"
            >
              <IconX className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {team.teammates.length === 0 && suggested.length > 0 && (
        <button
          type="button"
          onClick={() => team.setTeammates(suggested.slice(0, team.roomLeft))}
          className="mt-3 block max-w-full truncate rounded-full border border-ink/15 px-3.5 py-2 text-left text-sm font-light text-ink transition-colors hover:bg-surface-2"
        >
          Same team as last time: {suggested.join(", ")}
        </button>
      )}
      {team.roomLeft > 0 && (
        <Input
          type="email"
          inputMode="email"
          value={team.draft}
          onChange={(e) => {
            team.setDraft(e.target.value);
            team.setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              team.commit();
            }
          }}
          onBlur={() => team.draft.trim() && team.commit()}
          placeholder="teammate@example.com"
          aria-label="Teammate email"
          aria-invalid={!!team.error}
          className="mt-3 h-11"
        />
      )}
      {team.error && <p className="mt-2 text-xs text-red-400">{team.error}</p>}
    </section>
  );
}
