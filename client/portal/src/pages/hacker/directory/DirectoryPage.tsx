import {
  IconAdjustmentsHorizontal,
  IconChevronLeft,
  IconChevronRight,
  IconHelpCircle,
  IconPencil,
  IconScan,
  IconSearch,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { ConnectScanner } from "@/components/ConnectScanner";
import { SpotlightTour, type TourStep } from "@/components/SpotlightTour";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useDebouncedChange, useIsMobile } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { DirectoryWelcome } from "./components/DirectoryWelcome";
import { ExploreIntro } from "./components/ExploreIntro";
import { MemberDialog } from "./components/MemberDialog";
import { Polaroid } from "./components/Polaroid";
import { type FeedItem, SwipeDeck } from "./components/SwipeDeck";
import { FIELD_CLASS, PACE_LEVELS, PRESET_INTERESTS } from "./constants";
import { directoryQueryKey, useDirectoryStore } from "./store";
import type {
  DirectoryMember,
  DirectoryPace,
  DirectoryQuery,
  DirectoryRole,
  DirectoryTab,
} from "./types";
import { useDirectoryBase } from "./utils";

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
  const dir = useDirectoryStore((s) => s.page);
  const opened = useDirectoryStore((s) => s.opened);
  const loading = useDirectoryStore((s) => s.loading);
  const welcomed = useDirectoryStore((s) => !!s.status?.welcomed);
  const incoming = useDirectoryStore((s) => s.status?.pending_requests ?? 0);
  const fetchMembers = useDirectoryStore((s) => s.fetchMembers);
  const fetchMember = useDirectoryStore((s) => s.fetchMember);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [paces, setPaces] = useState<DirectoryPace[]>([]);
  const [teammates, setTeammates] = useState<number[]>([]);
  const [roles, setRoles] = useState<DirectoryRole[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [seed] = useState(sessionSeed);

  const tab = (searchParams.get("tab") as DirectoryTab | null) ?? "all";
  const openUserId = searchParams.get("user");
  const organizer = role === "admin" || role === "super_admin";
  const isMobile = useIsMobile();
  const steps = useMemo(() => tourSteps(role === "hacker"), [role]);

  useDebouncedChange(query.trim(), 250, setDebouncedQuery);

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

  // Any change to the search, filters or tab starts back on the first page.
  const filterKey = JSON.stringify([
    debouncedQuery,
    interests,
    paces,
    teammates,
    roles,
    companies,
    tab,
  ]);
  const [paging, setPaging] = useState({ key: filterKey, page: 0 });
  const pageCount = dir ? Math.max(1, Math.ceil(dir.total / dir.page_size)) : 1;
  // Clamped, so a list that shrank since the last load refetches a real page.
  const page = Math.min(
    paging.key === filterKey ? paging.page : 0,
    pageCount - 1,
  );
  const goToPage = (next: number) => {
    setPaging({ key: filterKey, page: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const myTag = (m: DirectoryMember) =>
    m.hidden || m.hidden_by_self
      ? "You · hidden"
      : !m.display_name
        ? "You · not listed yet"
        : "You";

  const queryKey = directoryQueryKey({
    page,
    seed,
    query: debouncedQuery,
    interests,
    paces,
    teammates,
    roles,
    companies,
    // Explore is for meeting new people, so it skips your connections.
    tab: isMobile && tab === "all" ? "discover" : tab,
  });
  // The store keeps the last page (another tab, or an earlier visit), so its
  // cards only show once they answer this exact query.
  const current = useDirectoryStore((s) => s.pageKey === queryKey);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMembers(
      JSON.parse(queryKey) as DirectoryQuery,
      controller.signal,
    );
    return () => controller.abort();
  }, [fetchMembers, queryKey]);

  const members = (current && dir?.members) || [];
  const me = dir?.me ?? null;
  const openMember =
    [...members, me, opened].find((m) => m?.user_id === openUserId) ?? null;

  // A link to someone who isn't on this page (a notification, say) loads them alone.
  useEffect(() => {
    if (!openUserId || !dir || loading || openMember) return;
    const controller = new AbortController();
    void fetchMember(openUserId, controller.signal).then((found) => {
      if (!found) setParam("user", null);
    });
    return () => controller.abort();
  }, [openUserId, dir, loading, openMember, fetchMember, setParam]);

  const filterCount =
    interests.length +
    paces.length +
    teammates.length +
    roles.length +
    companies.length;
  const showMe = !!me && tab === "all" && !debouncedQuery && filterCount === 0;
  const connectBlock =
    me?.hidden || me?.hidden_by_self
      ? "hidden"
      : !me?.display_name || !me.photo_url
        ? "incomplete"
        : null;

  // listed counts your card too when others can see it.
  const othersListed =
    (dir?.listed ?? 0) -
    (me && !me.hidden && !me.hidden_by_self && me.display_name ? 1 : 0);
  const emptyText =
    current && members.length === 0
      ? tab === "requests"
        ? "No requests yet."
        : tab === "connections"
          ? "No connections yet. Tap someone to connect."
          : query || filterCount
            ? "Nobody matches that yet."
            : // Explore leaves out connections, so others listed means you know them all.
              isMobile && othersListed > 0
              ? "You're connected with everyone here. Check back as more people join."
              : "You're one of the first here. Check back soon."
      : null;
  const feedItems: FeedItem[] = [
    ...(showMe && page === 0
      ? [
          {
            member: me,
            tag: myTag(me),
            faded: me.hidden || me.hidden_by_self || !me.display_name,
            tour: "me",
          },
        ]
      : []),
    ...members.map((m, i) => ({
      member: m,
      tag: cardTag(m),
      tour: i === 0 ? "card" : undefined,
    })),
  ];

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const startTour = () => {
    setParam("tab", null);
    setFiltersOpen(true);
    setTouring(true);
  };

  const tabList = (
    <div
      role="tablist"
      aria-label="Directory views"
      data-tour="tabs"
      className="flex shrink-0 gap-2 overflow-x-auto [scrollbar-width:none] max-md:min-w-0 max-md:flex-1 md:mt-4"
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
  );

  return (
    // Phones get Explore, a card stack filling the screen above the tab bar.
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 max-md:flex max-md:h-[calc(100svh-5rem-env(safe-area-inset-bottom))] max-md:flex-col max-md:pb-0 md:max-w-none md:px-8 md:pt-6">
      <div className="flex shrink-0 items-start justify-between gap-3 max-md:items-center">
        {/* Phones put the tabs here instead, keeping the heading for screen readers. */}
        <div className="max-md:sr-only">
          <h1 className="text-2xl font-light tracking-tight text-ink">
            {isMobile ? "Explore" : "Directory"}
          </h1>
          <p className="mt-1 text-sm font-light text-ink/65 max-md:hidden">
            {!!dir?.listed && (
              <>
                <span className="font-semibold text-ink">{dir.listed}</span>{" "}
                {dir.listed === 1 ? "person" : "people"} in the directory so
                far.{" "}
              </>
            )}
            Connect to swap contacts.
          </p>
        </div>
        {isMobile && tabList}
        <div className="flex shrink-0 items-center gap-1 max-md:gap-0">
          {/* Phones scan from the tab bar and learn Explore from its own intro. */}
          {!isMobile && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setScanning(true)}
                    aria-label="Scan a code"
                    className="flex size-11 items-center justify-center rounded-full text-ink/65 transition-colors hover:text-ink"
                  >
                    <IconScan className="size-5" strokeWidth={1.5} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Scan a code</TooltipContent>
              </Tooltip>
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
                <TooltipContent side="bottom">
                  Take the tour again
                </TooltipContent>
              </Tooltip>
            </>
          )}
          <Button
            asChild
            variant="outline"
            className="h-10 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
          >
            <Link to={`${base}/me`} data-tour="edit-profile">
              <IconPencil className="size-4" strokeWidth={1.5} />
              <span className="max-md:hidden">Edit my profile</span>
              <span className="sr-only md:hidden">Edit</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* Phones get Explore without search or filters. */}
      {!isMobile && (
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
      )}

      {filtersOpen && !isMobile && (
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
          {!!dir?.companies.length && (
            <div>
              <p className="text-xs font-light text-ink/55">Company</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {dir.companies.map((c) => (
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

      {!isMobile && tabList}

      {!current ? (
        isMobile ? (
          <Skeleton className="mt-4 min-h-0 flex-1 rounded-sm" />
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/5.8] rounded-sm" />
            ))}
          </div>
        )
      ) : isMobile ? (
        <>
          {feedItems.length > 0 && (
            <SwipeDeck
              items={feedItems}
              userId={userId}
              organizer={organizer}
              connectBlock={connectBlock}
              key={`${filterKey}:${page}`}
              className="mt-4 min-h-0 flex-1"
              footer={
                emptyText ? (
                  <p className="px-6 text-sm font-light text-ink/65">
                    {emptyText}
                  </p>
                ) : (
                  <>
                    <p className="text-sm font-light text-ink/65">
                      {page < pageCount - 1
                        ? "That's everyone on this page."
                        : "You've seen everyone."}
                    </p>
                    <Button
                      onClick={() =>
                        setPaging({
                          key: filterKey,
                          page: page < pageCount - 1 ? page + 1 : 0,
                        })
                      }
                      className="h-11 rounded-full bg-tide px-6 text-white hover:bg-tide-hover"
                    >
                      {page < pageCount - 1 ? "Keep going" : "Start over"}
                    </Button>
                  </>
                )
              }
            />
          )}
          {/* With your own card in the deck, the message shows once it is swiped. */}
          {emptyText && feedItems.length === 0 && (
            <p className="pt-12 text-center text-sm font-light text-ink/65">
              {emptyText}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {showMe && page === 0 && (
              <button
                type="button"
                data-tour="me"
                onClick={() => setParam("user", me.user_id)}
                className="text-left focus-visible:outline-none"
              >
                <Polaroid
                  member={me}
                  faded={me.hidden || me.hidden_by_self || !me.display_name}
                  tag={myTag(me)}
                />
              </button>
            )}
            {members.map((m, i) => (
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
          {pageCount > 1 && (
            <nav
              aria-label="Directory pages"
              className="mt-8 flex items-center justify-center gap-3"
            >
              <Button
                variant="outline"
                onClick={() => goToPage(page - 1)}
                disabled={page === 0}
                className="h-10 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
              >
                <IconChevronLeft className="size-4" strokeWidth={1.5} />
                Prev
              </Button>
              <span className="text-sm font-light text-ink/65">
                Page {page + 1} of {pageCount}
              </span>
              <Button
                variant="outline"
                onClick={() => goToPage(page + 1)}
                disabled={page === pageCount - 1}
                className="h-10 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
              >
                Next
                <IconChevronRight className="size-4" strokeWidth={1.5} />
              </Button>
            </nav>
          )}
          {emptyText && (
            <p className="pt-12 text-center text-sm font-light text-ink/65">
              {emptyText}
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

      <Dialog open={scanning} onOpenChange={setScanning}>
        <DialogContent className="max-w-md rounded-xl p-5">
          <DialogTitle className="text-xl font-light tracking-tight">
            Scan a code
          </DialogTitle>
          <DialogDescription className="text-sm font-light text-ink/65">
            Point at someone&apos;s code to open their card, or at a
            sponsor&apos;s booth code.
          </DialogDescription>
          <ConnectScanner className="mt-2" />
        </DialogContent>
      </Dialog>

      {/* On phones the Explore intro follows the welcome in place of the tour. */}
      <DirectoryWelcome onShowAround={isMobile ? () => {} : startTour} />
      {/* Waits for the welcome, so the two never stack. */}
      {isMobile && <ExploreIntro ready={welcomed && !touring} />}
      {touring && (
        <SpotlightTour steps={steps} onDone={() => setTouring(false)} />
      )}
    </div>
  );
}
