import { IconChevronRight } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { useDirectoryStore } from "@/pages/hacker/directory/store";
import { isLightLogo } from "@/shared/lib/logo-image";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { fetchSponsorTeam, type SponsorTeamMember } from "./api";

// Each branch draws its own piece of the trunk (before:) and its elbow
// (after:); the last one stops the trunk at its elbow.
const BRANCH_CLASS =
  "relative pl-6 before:absolute before:top-0 before:left-0 before:h-full before:border-l before:border-ink/15 last:before:h-1/2 after:absolute after:top-1/2 after:left-0 after:w-4 after:border-t after:border-ink/15";

const ROW_CLASS =
  "flex min-h-14 items-center gap-3 rounded-lg px-3 py-2 transition-colors";

interface TeamTreeProps {
  sponsorId: string;
  sponsorName: string;
  /** Set when access was granted to the whole domain. */
  domain: string;
}

/**
 * The sponsor's company and everyone signed in to HARP for it. Members with
 * a directory card link to it, so teammates can connect with each other.
 */
export function TeamTree({ sponsorId, sponsorName, domain }: TeamTreeProps) {
  const myId = useUserStore((s) => s.user?.id);
  const directory = useDirectoryStore((s) => s.status?.access ?? false);
  const [members, setMembers] = useState<SponsorTeamMember[] | null>(null);
  const [lightLogo, setLightLogo] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchSponsorTeam(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setMembers(res.status === 200 && res.data ? res.data.members : []);
    });
    return () => controller.abort();
  }, []);

  return (
    <div className="p-3">
      <div className="flex items-center gap-3 px-1 py-1">
        <Avatar
          className={cn(
            "size-11 rounded-lg",
            lightLogo ? "bg-black" : "bg-white",
          )}
        >
          <AvatarImage
            src={`/v1/public/sponsors/${encodeURIComponent(sponsorId)}/logo`}
            alt=""
            onLoad={(e) => setLightLogo(isLightLogo(e.currentTarget))}
            className="object-contain p-1"
          />
          <AvatarFallback className="rounded-lg bg-ink/10 text-ink">
            {sponsorName[0]?.toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate text-base font-normal text-ink">
            {sponsorName}
          </p>
          <p className="truncate text-xs font-light text-ink/65">
            {[
              domain,
              members &&
                `${members.length} ${members.length === 1 ? "person" : "people"} on HARP`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>

      <ul className="mt-2 ml-6.5">
        {members === null
          ? [0, 1].map((i) => (
              <li key={i} className={BRANCH_CLASS}>
                <Skeleton className="my-1 h-12 w-full rounded-lg" />
              </li>
            ))
          : members.map((m) => (
              <li key={m.user_id} className={BRANCH_CLASS}>
                <MemberRow
                  member={m}
                  me={m.user_id === myId}
                  directory={directory}
                />
              </li>
            ))}
      </ul>
    </div>
  );
}

function MemberRow({
  member,
  me,
  directory,
}: {
  member: SponsorTeamMember;
  me: boolean;
  directory: boolean;
}) {
  const name = member.display_name ?? member.email;
  // Your own row opens your card to edit; anyone else's opens theirs to connect.
  const to = !directory
    ? null
    : me
      ? "/sponsor/directory/me"
      : member.display_name
        ? `/sponsor/directory?user=${encodeURIComponent(member.user_id)}`
        : null;
  const hint = me
    ? member.display_name
      ? "Your directory card"
      : "Set up your directory card"
    : member.display_name
      ? member.email
      : "No directory card yet";

  const content = (
    <>
      <Avatar className="size-9">
        {member.photo_url && <AvatarImage src={member.photo_url} alt="" />}
        <AvatarFallback className="bg-ink/10 text-sm text-ink">
          {name[0]?.toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-normal text-ink">
          <span className="truncate">{name}</span>
          {me && (
            <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5 text-xs font-light text-ink/80">
              You
            </span>
          )}
        </p>
        <p className="truncate text-xs font-light text-ink/65">{hint}</p>
      </div>
    </>
  );

  if (!to) return <div className={ROW_CLASS}>{content}</div>;
  return (
    <Link
      to={to}
      className={cn(
        ROW_CLASS,
        "outline-none hover:bg-ink/5 focus-visible:bg-ink/5",
      )}
    >
      {content}
      <IconChevronRight className="size-4 shrink-0 text-ink/45" />
    </Link>
  );
}
