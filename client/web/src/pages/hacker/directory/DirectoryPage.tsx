import {
  IconAdjustmentsHorizontal,
  IconArrowsShuffle,
  IconChevronLeft,
  IconChevronRight,
  IconHelpCircle,
  IconInfoCircle,
  IconMessageCircle,
  IconPencil,
  IconScan,
  IconSearch,
  IconUser,
} from "@tabler/icons-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { ConnectScanner } from "@/components/ConnectScanner";
import { SpotlightTour, type TourStep } from "@/components/SpotlightTour";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useDebouncedChange, useIsMobile } from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { CreateTeamButton } from "../team/components/TeamSection";
import { useTeamStore } from "../team/store";
import { DirectoryWelcome } from "./components/DirectoryWelcome";
import { ExploreIntro } from "./components/ExploreIntro";
import { MemberDialog } from "./components/MemberDialog";
import { Polaroid } from "./components/Polaroid";
import { type FeedItem, SwipeDeck } from "./components/SwipeDeck";
import { TeamsList } from "./components/TeamsList";
import { FIELD_CLASS, PACE_LEVELS, PRESET_INTERESTS } from "./constants";
import { directoryQueryKey, useDirectoryStore } from "./store";
import type {
  DirectoryMember,
  DirectoryPace,
  DirectoryQuery,
  DirectoryRole,
  DirectoryTab,
} from "./types";
import {
  directoryWindow,
  memberBadge,
  memberInitials,
  memberName,
  useDirectoryBase,
} from "./utils";

// Desktop pages are whole grid rows, so the last row never has gaps.
const GRID_ROWS = 5;
// The phone feed is a swipe deck, not a grid.
const MOBILE_PAGE_SIZE = 40;
// The grid's columns at each breakpoint (Tailwind sm/lg/xl/2xl), widest first.
const GRID_BREAKPOINTS: [query: string, columns: number][] = [
  ["(min-width: 96rem)", 6],
  ["(min-width: 80rem)", 5],
  ["(min-width: 64rem)", 4],
  ["(min-width: 40rem)", 3],
];

const gridColumns = () =>
  GRID_BREAKPOINTS.find(([q]) => window.matchMedia(q).matches)?.[1] ?? 2;

function subscribeGridColumns(onChange: () => void) {
  const queries = GRID_BREAKPOINTS.map(([q]) => window.matchMedia(q));
  queries.forEach((m) => m.addEventListener("change", onChange));
  return () =>
    queries.forEach((m) => m.removeEventListener("change", onChange));
}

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
    // Skipped once you're on a team, when the button is gone.
    {
      target: '[data-tour="create-team"]',
      title: "Start a team",
      body: "Name your team, then invite up to three teammates by their Harp email. The Teams tab shows every team and who's on it.",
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
  { value: "all", label: "Explore" },
  { value: "requests", label: "Requests" },
  { value: "connections", label: "Connections" },
  { value: "teams", label: "Teams" },
  { value: "booth", label: "Booth visitors" },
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

const SEED_KEY = "harp-directory-seed";

function sessionSeed(): string {
  try {
    let seed = sessionStorage.getItem(SEED_KEY);
    if (!seed) {
      seed = Math.random().toString(36).slice(2);
      sessionStorage.setItem(SEED_KEY, seed);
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
  const navigate = useNavigate();
  // Loaded by the hacker layout; organizers and sponsors never have it.
  const noTeam = useTeamStore((s) => !!s.data && !s.data.team);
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
  const [replayingWelcome, setReplayingWelcome] = useState(false);
  const [replayingIntro, setReplayingIntro] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [seed, setSeed] = useState(sessionSeed);
  const photoUrl = useUserStore((s) => s.user?.profilePictureUrl);

  const tab = (searchParams.get("tab") as DirectoryTab | null) ?? "all";
  const openUserId = searchParams.get("user");
  const organizer = role === "admin" || role === "super_admin";
  const isMobile = useIsMobile();
  const steps = useMemo(() => tourSteps(role === "hacker"), [role]);
  const columns = useSyncExternalStore(subscribeGridColumns, gridColumns);
  const pageSize = isMobile ? MOBILE_PAGE_SIZE : columns * GRID_ROWS;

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
  const filterCount =
    interests.length +
    paces.length +
    teammates.length +
    roles.length +
    companies.length;
  // Your own card opens the first page of the unfiltered desktop grid, taking
  // a slot. Phones reach it from the photo in the top row instead.
  const meSlot =
    !isMobile && tab === "all" && !debouncedQuery && filterCount === 0;
  const [paging, setPaging] = useState({ key: filterKey, page: 0 });
  // Bumped by "Start over" so the deck remounts even when it's already on
  // page 0 (a single page), where the page change alone would be a no-op.
  const [deckRound, setDeckRound] = useState(0);
  const pageCount = dir
    ? Math.max(1, Math.ceil((dir.total + (meSlot ? 1 : 0)) / pageSize))
    : 1;
  // Clamped, so a list that shrank since the last load refetches a real page.
  const page = Math.min(
    paging.key === filterKey ? paging.page : 0,
    pageCount - 1,
  );
  const randomize = () => {
    const next = Math.random().toString(36).slice(2);
    try {
      sessionStorage.setItem(SEED_KEY, next);
    } catch {
      // Storage blocked: the new order lasts until the page reloads
    }
    setSeed(next);
    setPaging({ key: filterKey, page: 0 });
  };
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

  const queryKey = directoryQueryKey(
    tab === "teams"
      ? // Teams load on their own; one card keeps yours and the open-card lookup.
        {
          offset: 0,
          limit: 1,
          seed,
          query: "",
          interests: [],
          paces: [],
          teammates: [],
          roles: [],
          companies: [],
          tab: "all",
        }
      : {
          ...directoryWindow(page, pageSize, meSlot),
          seed,
          query: debouncedQuery,
          interests,
          paces,
          teammates,
          roles,
          companies,
          // Explore is for meeting new people, so it skips your connections.
          tab: isMobile && tab === "all" ? "discover" : tab,
        },
  );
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

  const showMe = !!me && meSlot;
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
          : tab === "booth"
            ? "No booth visitors yet. Hackers who scan your booth QR and share show up here."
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
    setTouring(true);
  };

  const tabList = (
    <div
      role="tablist"
      aria-label="Directory views"
      data-tour="tabs"
      className="flex shrink-0 gap-2 overflow-x-auto [scrollbar-width:none] max-md:min-w-0 max-md:flex-1 md:mt-4"
    >
      {TABS.filter((t) =>
        // Booth visitors are a sponsor's; teams are everyone else's.
        t.value === "booth"
          ? role === "sponsor"
          : t.value !== "teams" || role !== "sponsor",
      ).map((t) => (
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

  const pageNav = pageCount > 1 && (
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
  );

  return (
    // Phones get Explore, a card stack filling the screen above the tab bar.
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 max-md:flex max-md:h-[calc(100svh-6rem-env(safe-area-inset-bottom))] max-md:flex-col max-md:pb-0 md:max-w-none md:px-8 md:pt-6">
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
        {/* Phones scan from the tab bar and learn Explore from its own intro. */}
        {!isMobile && (
          <div className="flex shrink-0 items-center gap-1">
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
                  onClick={() => setReplayingWelcome(true)}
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
                Edit my profile
              </Link>
            </Button>
            {noTeam && (
              <div data-tour="create-team" className="ml-2">
                <CreateTeamButton
                  className="h-10 w-auto px-4 text-sm"
                  onCreated={() => navigate("/app/profile?editTeam=1#team")}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Phones: your photo opens your card's editor, the shuffle button reshuffles the deck. */}
      {isMobile && (
        <>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to={`${base}/me`}
              aria-label="Edit my profile"
              className="shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Avatar className="size-11 shrink-0 rounded-full border border-ink/15">
                <AvatarImage src={photoUrl || undefined} alt="" />
                <AvatarFallback className="rounded-full bg-surface-2">
                  <IconUser aria-hidden className="size-5" strokeWidth={1.5} />
                </AvatarFallback>
              </Avatar>
            </Link>
            <div className="relative min-w-0 flex-1">
              <IconSearch
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
                strokeWidth={1.5}
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search the directory"
                className={cn(FIELD_CLASS, "h-11 rounded-full pl-10")}
              />
            </div>
            {tab !== "teams" && (
              <Button
                variant="outline"
                size="icon"
                onClick={randomize}
                aria-label="Randomize"
                className="size-11 shrink-0 rounded-full border-ink/15 bg-transparent text-ink hover:bg-surface-2"
              >
                <IconArrowsShuffle className="size-5" strokeWidth={1.5} />
              </Button>
            )}
          </div>
          <div className="mt-4 flex shrink-0 items-center gap-2">
            {tabList}
            <button
              type="button"
              onClick={() => setReplayingIntro(true)}
              aria-label="How Explore works"
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink/65 transition-colors hover:text-ink"
            >
              <IconInfoCircle className="size-5" strokeWidth={1.5} />
            </button>
          </div>
        </>
      )}

      {/* Phones search from the row above and get no filters. */}
      {!isMobile && (
        <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
          <PopoverAnchor className="mt-5 flex gap-2">
            <div className="relative flex-1" data-tour="search">
              <IconSearch
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
                strokeWidth={1.5}
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  tab === "teams"
                    ? "Search teams or members"
                    : "Search names, skills, interests"
                }
                aria-label="Search the directory"
                className={cn(FIELD_CLASS, "h-11 rounded-full pl-10")}
              />
            </div>
            {tab !== "teams" && (
              <PopoverTrigger asChild>
                <button
                  type="button"
                  data-tour="filters"
                  className={cn(
                    chipClass(filtersOpen || filterCount > 0),
                    "h-11",
                  )}
                >
                  <IconAdjustmentsHorizontal
                    className="size-4"
                    strokeWidth={1.5}
                  />
                  <span className="hidden sm:inline">Filters</span>
                  {filterCount > 0 && <span>{filterCount}</span>}
                </button>
              </PopoverTrigger>
            )}
          </PopoverAnchor>
          {/* Floats over the grid so opening it doesn't push the cards down. */}
          <PopoverContent
            align="start"
            side="bottom"
            sideOffset={12}
            avoidCollisions={false}
            className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) space-y-3 overflow-y-auto rounded-xl border-ink/10 bg-surface/60! p-4 text-ink shadow-xl backdrop-blur-xl"
          >
            <div>
              <p className="text-xs text-ink">Who</p>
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
                <p className="text-xs text-ink">Company</p>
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
              <p className="text-xs text-ink">Weekend pace</p>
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
              <p className="text-xs text-ink">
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
              <p className="text-xs text-ink">Interests</p>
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
          </PopoverContent>
        </Popover>
      )}

      {!isMobile && tabList}

      {tab === "teams" ? (
        <TeamsList
          query={debouncedQuery}
          me={me}
          onOpen={(id) => setParam("user", id)}
        />
      ) : !current ? (
        isMobile ? (
          <Skeleton className="mt-3 min-h-0 flex-1 rounded-sm" />
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: columns * 2 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/5.8] rounded-sm" />
            ))}
          </div>
        )
      ) : isMobile && tab !== "all" ? (
        // Requests and connections are a list to scan, not a deck to swipe.
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pb-4">
          {emptyText ? (
            <p className="pt-12 text-center text-sm font-light text-ink/65">
              {emptyText}
            </p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {members.map((m) => (
                <li key={m.user_id}>
                  <button
                    type="button"
                    onClick={() => setParam("user", m.user_id)}
                    className="flex w-full items-center gap-3 py-3 text-left focus-visible:bg-surface-2 focus-visible:outline-none"
                  >
                    <Avatar className="size-12 rounded-full">
                      <AvatarImage
                        src={m.photo_thumb_url || m.photo_url || undefined}
                        alt=""
                        className="object-cover"
                      />
                      <AvatarFallback className="rounded-full bg-surface-2 text-sm text-ink/65">
                        {memberInitials(m)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-ink">
                        {memberName(m)}
                      </span>
                      <span className="block truncate text-xs font-light text-ink/55">
                        {[memberBadge(m), cardTag(m)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {m.connection?.note && (
                      <IconMessageCircle
                        role="img"
                        aria-label="Sent with a message"
                        className="size-4 shrink-0 text-ink/55"
                        strokeWidth={1.75}
                      />
                    )}
                    <IconChevronRight
                      className="size-4 shrink-0 text-ink/40"
                      strokeWidth={1.5}
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pageNav}
        </div>
      ) : isMobile ? (
        <>
          {feedItems.length > 0 && (
            <SwipeDeck
              items={feedItems}
              userId={userId}
              organizer={organizer}
              connectBlock={connectBlock}
              key={`${filterKey}:${seed}:${page}:${deckRound}`}
              className="mt-3 min-h-0 flex-1"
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
                      onClick={() => {
                        if (page >= pageCount - 1) setDeckRound((r) => r + 1);
                        setPaging({
                          key: filterKey,
                          page: page < pageCount - 1 ? page + 1 : 0,
                        });
                      }}
                      className="h-11 rounded-full bg-tide px-6 text-white hover:bg-tide-hover"
                    >
                      {page < pageCount - 1 ? "Keep going" : "Start over"}
                    </Button>
                  </>
                )
              }
            />
          )}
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
          {pageNav}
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
      <DirectoryWelcome
        replay={replayingWelcome}
        onShowAround={startTour}
        onClose={() => setReplayingWelcome(false)}
      />
      {/* Waits for the welcome, so the two never stack. */}
      {isMobile && (
        <ExploreIntro
          ready={welcomed && !touring}
          replay={replayingIntro}
          onClose={() => setReplayingIntro(false)}
        />
      )}
      {touring && (
        <SpotlightTour steps={steps} onDone={() => setTouring(false)} />
      )}
    </div>
  );
}
