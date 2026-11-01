import { useState } from "react";

import { isEmail, parseEmails } from "./utils";

/** The teammates typed into a TeamEmailsField, and the box being typed in. */
export function useTeamEmails(userEmail: string, maxTeamSize: number) {
  const [teammates, setTeammates] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const roomLeft = maxTeamSize - 1 - teammates.length;

  // Adds whatever is typed or pasted, keeping anything invalid in the box so
  // it can be fixed rather than retyped. Returns the team, or null while the
  // box still holds something that isn't an email.
  const commit = (): string[] | null => {
    const parsed = parseEmails(draft).filter(
      (e) => e !== userEmail.toLowerCase() && !teammates.includes(e),
    );
    const invalid = parsed.filter((e) => !isEmail(e));
    const valid = parsed.filter(isEmail).slice(0, Math.max(roomLeft, 0));
    const next = [...teammates, ...valid];
    setTeammates(next);
    setDraft(invalid.join(" "));
    setError(
      invalid.length > 0
        ? `${invalid.join(", ")} isn't an email address`
        : parsed.filter(isEmail).length > valid.length
          ? `A team has at most ${maxTeamSize} people`
          : "",
    );
    return invalid.length > 0 ? null : next;
  };

  const reset = () => {
    setTeammates([]);
    setDraft("");
    setError("");
  };

  return {
    teammates,
    setTeammates,
    draft,
    setDraft,
    error,
    setError,
    roomLeft,
    commit,
    reset,
  };
}
