import {
  IconAdjustmentsHorizontal,
  IconHelpCircle,
  IconPencil,
  IconSearch,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { SpotlightTour, type TourStep } from "@/components/SpotlightTour";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { DirectoryWelcome } from "./components/DirectoryWelcome";
import { MemberDialog } from "./components/MemberDialog";
import { Polaroid } from "./components/Polaroid";
import { FIELD_CLASS, PACE_LEVELS, PRESET_INTERESTS } from "./constants";
import { useDirectoryStore } from "./store";
import type {
  DirectoryMember,
  DirectoryPace,
  DirectoryRole,
  DirectoryTab,
} from "./types";
import {
  filterMembers,
  incomingRequests,
  seededShuffle,
  useDirectoryBase,
} from "./utils";

/** The tour, worded for hackers or for organizers and sponsors. */
function tourSteps(hacker: boolean): TourStep[] {
  return [
    {
      target: '[data-tour="me"]',
      title: "This is you",
      body: hacker
        ? "Your polaroid, as everyone else sees it. You can personalize this."
        : "Your polaroid, as everyone else sees it. Your badge tells hackers who you are.",
    },
    {
      target: '[data-tour="edit-profile"]',
      title: "Set up your card",
      body: hacker
        ? "Add a headshot, pronouns, an icebreaker, your top skills, interests, weekend pace, and how people can reach you."
        : "Add a headshot, your title, an icebreaker, your skills, interests, and how people can reach you. You'll be listed once you save it.",
    },
    ...SHARED_TOUR_STEPS,
  ];
}

const SHARED_TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="search"]',
    title: "Find people",
    body: "Search by name or skill, like “React” or “hardware”.",
  },
  {
    target: '[data-tour="filters"]',
    title: "Filter",
    body: "Narrow down to hackers, organizers or sponsors, by interests, or by how hard someone plans to go this weekend.",
  },
  {
    target: '[data-tour="card"]',
    title: "Connect",
    body: "Tap anyone to see their card and send a connect request, with an optional note.",
  },
  {
    target: '[data-tour="tabs"]',
    title: "Requests and connections",
    body: "Accept requests here. Once you're connected, their Discord and contacts show on their card.",
  },
];

const ROLES: { value: DirectoryRole; label: string }[] = [
  { value: "hacker", label: "Hackers" },
  { value: "organizer", label: "Organizers" },
  { value: "sponsor", label: "Sponsors" },
];

const TABS: { value: DirectoryTab; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "requests", label: "Requests" },
  { value: "connections", label: "Connections" },
];

const CHIP_BASE =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-light transition-colors";
const chipClass = (selected: boolean) =>
  cn(
    CHIP_BASE,
    selected
      ? "border-transparent bg-tide text-white hover:bg-tide-hover"
      : "border-ink/10 text-ink/65 hover:text-ink",
  );

function sessionSeed(): string {
  try {
    let seed = sessionStorage.getItem("harp-directory-seed");
    if (!seed) {
      seed = Math.random().toString(36).slice(2);
      sessionStorage.setItem("harp-directory-seed", seed);
    }
    return seed;
  } catch {
    return "harp";
  }
}

function cardTag(m: DirectoryMember): string | undefined {
  if (!m.connection) return undefined;
  if (m.connection.status === "accepted") return "Connected";
  return m.connection.outgoing ? "Requested" : "Wants to connect";
}

export default function DirectoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = useUserStore((s) => s.user?.id);
  const role = useUserStore((s) => s.user?.role);
  const base = useDirectoryBase();
  const members = useDirectoryStore((s) => s.members);
  const loading = useDirectoryStore((s) => s.loading);
  const fetchMembers = useDirectoryStore((s) => s.fetchMembers);

  const [query, setQuery] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [paces, setPaces] = useState<DirectoryPace[]>([]);
  const [teammates, setTeammates] = useState<number[]>([]);
  const [roles, setRoles] = useState<DirectoryRole[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const [seed] = useState(sessionSeed);

  const tab = (searchParams.get("tab") as DirectoryTab | null) ?? "all";
  const openUserId = searchParams.get("user");
  const organizer = role === "admin" || role === "super_admin";
  const steps = useMemo(() => tourSteps(role === "hacker"), [role]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMembers(controller.signal);
    return () => controller.abort();
  }, [fetchMembers]);

  const setParam = useCallback(
    (key: string, value: string | null) =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const me = members.find((m) => m.user_id === userId) ?? null;
  const others = useMemo(
    () =>
      seededShuffle(
        members.filter((m) => m.user_id !== userId),
        seed,
      ),
    [members, userId, seed],
  );
  const visible = useMemo(() => {
    const list = filterMembers(others, {
      query,
      interests,
      paces,
      teammates,
      roles,
      companies,
      tab,
    });
    // Requests waiting on you come before the ones you sent.
    return tab === "requests"
      ? [...list].sort(
          (a, b) =>
            Number(a.connection?.outgoing) - Number(b.connection?.outgoing),
        )
      : list;
  }, [others, query, interests, paces, teammates, roles, companies, tab]);
  const companyOptions = useMemo(
    () =>
      [
        ...new Set(
          members.flatMap((m) =>
            m.role === "sponsor" && m.company ? [m.company] : [],
          ),
        ),
      ].sort(),
    [members],
  );
  const incoming = incomingRequests(members);
  const filterCount =
    interests.length +
    paces.length +
    teammates.length +
    roles.length +
    companies.length;
  const showMe = !!me && tab === "all" && !query && filterCount === 0;
  const openMember = members.find((m) => m.user_id === openUserId) ?? null;
  const connectBlock =
    me?.hidden || me?.hidden_by_self
      ? "hidden"
      : !me?.display_name || !me.photo_url
        ? "incomplete"
        : null;

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const startTour = () => {
    setParam("tab", null);
    setFiltersOpen(true);
    setTouring(true);
  };

  return (
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-6xl md:px-8 md:pt-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-light tracking-tight text-ink">
            Directory
          </h1>
          <p className="mt-1 text-sm font-light text-ink/65">
            Everyone who&apos;s coming. Connect to swap Discords.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={startTour}
                aria-label="Take the tour again"
                className="flex size-11 items-center justify-center rounded-full text-ink/65 transition-colors hover:text-ink"
              >
                <IconHelpCircle className="size-5" strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Take the tour again</TooltipContent>
          </Tooltip>
          <Button
            asChild
            variant="outline"
            className="h-10 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
          >
            <Link to={`${base}/me`} data-tour="edit-profile">
              <IconPencil className="size-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">Edit my profile</span>
              <span className="sm:hidden">Edit</span>
            </Link>
          </Button>
        </div>
      </div>

      <div className="mt-5 flex gap-2">
        <div className="relative flex-1" data-tour="search">
          <IconSearch
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
            strokeWidth={1.5}
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names, skills, interests"
            aria-label="Search the directory"
            className={cn(FIELD_CLASS, "h-11 rounded-full pl-10")}
          />
        </div>
        <button
          type="button"
          data-tour="filters"
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
          className={cn(chipClass(filtersOpen || filterCount > 0), "h-11")}
        >
          <IconAdjustmentsHorizontal className="size-4" strokeWidth={1.5} />
          <span className="hidden sm:inline">Filters</span>
          {filterCount > 0 && <span>{filterCount}</span>}
        </button>
      </div>

      {filtersOpen && (
        <div className="mt-3 space-y-3 rounded-xl border border-ink/10 bg-surface p-4">
          <div>
            <p className="text-xs font-light text-ink/55">Who</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ROLES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={roles.includes(r.value)}
                  onClick={() => setRoles((list) => toggle(list, r.value))}
                  className={chipClass(roles.includes(r.value))}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          {companyOptions.length > 0 && (
            <div>
              <p className="text-xs font-light text-ink/55">Company</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {companyOptions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={companies.includes(c)}
                    onClick={() => setCompanies((list) => toggle(list, c))}
                    className={chipClass(companies.includes(c))}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="text-xs font-light text-ink/55">Weekend pace</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {PACE_LEVELS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={paces.includes(p.value)}
                  onClick={() => setPaces((list) => toggle(list, p.value))}
                  className={chipClass(paces.includes(p.value))}
                >
                  <p.icon className="size-4" strokeWidth={1.5} />
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-light text-ink/55">
              Teammates they&apos;re looking for
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[1, 2, 3, 0].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={teammates.includes(n)}
                  onClick={() => setTeammates((list) => toggle(list, n))}
                  className={chipClass(teammates.includes(n))}
                >
                  {n === 0 ? "Not looking" : n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-light text-ink/55">Interests</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {PRESET_INTERESTS.map((i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={interests.includes(i)}
                  onClick={() => setInterests((list) => toggle(list, i))}
                  className={chipClass(interests.includes(i))}
                >
                  {i}
                </button>
              ))}
            </div>
          </div>
          {filterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setInterests([]);
                setPaces([]);
                setTeammates([]);
                setRoles([]);
                setCompanies([]);
              }}
              className="text-sm font-light text-ink/65 hover:text-ink"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Directory views"
        data-tour="tabs"
        className="mt-4 flex gap-2 overflow-x-auto"
      >
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setParam("tab", t.value === "all" ? null : t.value)}
            className={chipClass(tab === t.value)}
          >
            {t.label}
            {t.value === "requests" && incoming > 0 && (
              <span
                className={cn(
                  "flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs",
                  tab === t.value ? "bg-white text-tide" : "bg-tide text-white",
                )}
              >
                {incoming}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading && members.length === 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/5.8] rounded-sm" />
          ))}
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {showMe && (
              <button
                type="button"
                data-tour="me"
                onClick={() => setParam("user", me.user_id)}
                className="text-left focus-visible:outline-none"
              >
                <Polaroid
                  member={me}
                  faded={me.hidden || me.hidden_by_self || !me.display_name}
                  tag={
                    me.hidden || me.hidden_by_self
                      ? "You · hidden"
                      : !me.display_name
                        ? "You · not listed yet"
                        : "You"
                  }
                />
              </button>
            )}
            {visible.map((m, i) => (
              <button
                key={m.user_id}
                type="button"
                data-tour={i === 0 ? "card" : undefined}
                onClick={() => setParam("user", m.user_id)}
                className="text-left focus-visible:outline-none"
              >
                <Polaroid member={m} tag={cardTag(m)} />
              </button>
            ))}
          </div>
          {visible.length === 0 && (
            <p className="pt-12 text-center text-sm font-light text-ink/65">
              {tab === "requests"
                ? "No requests yet."
                : tab === "connections"
                  ? "No connections yet. Tap someone to connect."
                  : query || filterCount
                    ? "Nobody matches that yet."
                    : "You're one of the first here. Check back soon."}
            </p>
          )}
        </>
      )}

      {openMember && (
        <MemberDialog
          key={openMember.user_id}
          member={openMember}
          onOpenChange={(open) => !open && setParam("user", null)}
          isSelf={openMember.user_id === userId}
          canModerate={
            organizer &&
            openMember.role !== "organizer" &&
            openMember.user_id !== userId
          }
          connectBlock={connectBlock}
        />
      )}

      <DirectoryWelcome onShowAround={startTour} />
      {touring && (
        <SpotlightTour steps={steps} onDone={() => setTouring(false)} />
      )}
    </div>
  );
}
