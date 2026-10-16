import { IconArrowLeft } from "@tabler/icons-react";
import { useCallback, useEffect } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  GradingPageLayout,
  useGradingKeyboardShortcuts,
} from "@/pages/admin/_shared/grading";
import { useIsMobile } from "@/shared/hooks";
import { useUserStore } from "@/shared/stores";

import { useSponsorApplicantsStore } from "../applicants/store";
import { applicantName } from "../applicants/utils";
import { SponsorGradingDetails } from "./components/SponsorGradingDetails";
import { SponsorGradingPanel } from "./components/SponsorGradingPanel";
import {
  canNavigateNext,
  currentApplicant,
  useSponsorGradingStore,
} from "./store";

const BACK_URL = "/sponsor";

/**
 * Steps through applicants one at a time, like the admin review grading
 * page. The queue is whatever the URL's query selects: the filters from the
 * Applicants page, or an `ids` selection.
 */
export default function SponsorGradePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queueKey = searchParams.toString();

  const userId = useUserStore((s) => s.user?.id);
  const config = useSponsorApplicantsStore((s) => s.config);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);

  const applicants = useSponsorGradingStore((s) => s.applicants);
  const loading = useSponsorGradingStore((s) => s.loading);
  const loadingMore = useSponsorGradingStore((s) => s.loadingMore);
  const error = useSponsorGradingStore((s) => s.error);
  const currentIndex = useSponsorGradingStore((s) => s.currentIndex);
  const notes = useSponsorGradingStore((s) => s.notes);
  const notesLoading = useSponsorGradingStore((s) => s.notesLoading);
  const saving = useSponsorGradingStore((s) => s.saving);
  const applicant = useSponsorGradingStore(currentApplicant);
  const hasNext = useSponsorGradingStore(canNavigateNext);
  const fetchQueue = useSponsorGradingStore((s) => s.fetchQueue);
  const navigateNext = useSponsorGradingStore((s) => s.navigateNext);
  const navigatePrev = useSponsorGradingStore((s) => s.navigatePrev);
  const saveNote = useSponsorGradingStore((s) => s.saveNote);
  const toggleStar = useSponsorGradingStore((s) => s.toggleStar);
  const toggleViewed = useSponsorGradingStore((s) => s.toggleViewed);
  const reset = useSponsorGradingStore((s) => s.reset);

  const fields = config?.fields ?? [];
  // A super admin previewing has no sponsor team to star, mark or note for.
  const canUseTeam = !!config?.sponsor_id;

  useEffect(() => {
    if (useSponsorApplicantsStore.getState().config) return;
    const controller = new AbortController();
    void fetchConfig(controller.signal);
    return () => controller.abort();
  }, [fetchConfig]);

  useEffect(() => {
    const controller = new AbortController();
    reset();
    void fetchQueue(new URLSearchParams(queueKey), controller.signal);
    return () => {
      controller.abort();
      reset();
    };
  }, [fetchQueue, reset, queueKey]);

  const handleNext = useCallback(() => void navigateNext(), [navigateNext]);
  const handleToggleStar = useCallback(
    () => canUseTeam && void toggleStar(),
    [canUseTeam, toggleStar],
  );
  const handleToggleViewed = useCallback(
    () => canUseTeam && void toggleViewed(),
    [canUseTeam, toggleViewed],
  );
  // Mark viewed and move on: the quickest way through a fresh list.
  const handleViewedAndNext = useCallback(() => {
    if (!canUseTeam) return;
    const current = currentApplicant(useSponsorGradingStore.getState());
    if (current && !current.viewed) void toggleViewed();
    void navigateNext();
  }, [canUseTeam, toggleViewed, navigateNext]);

  useGradingKeyboardShortcuts({
    disabled: loading || loadingMore || !!error,
    canAct: canUseTeam && !!applicant,
    escapeUrl: BACK_URL,
    onNavigateNext: handleNext,
    onNavigatePrev: navigatePrev,
    onActionJ: handleToggleStar,
    onActionK: handleToggleViewed,
    onActionL: handleViewedAndNext,
  });

  const myNote = notes.find((n) => n.author_id === userId);

  // Grading is desk work: a phone (or a link opened on one) goes back.
  const isMobile = useIsMobile();
  if (isMobile) return <Navigate to={BACK_URL} replace />;

  return (
    <GradingPageLayout
      backUrl={BACK_URL}
      loading={loading}
      headerContent={
        applicant ? (
          <>
            <p className="font-semibold">{applicantName(applicant)}</p>
            <span className="hidden truncate text-sm text-muted-foreground sm:inline">
              {applicant.email}
            </span>
            {applicant.checked_in && (
              <Badge variant="secondary">Checked in</Badge>
            )}
            {applicant.starred && <Badge variant="secondary">Starred</Badge>}
            {applicant.viewed && <Badge variant="outline">Viewed</Badge>}
            {loadingMore && (
              <span className="text-xs text-muted-foreground">
                Loading more...
              </span>
            )}
          </>
        ) : null
      }
      currentIndex={currentIndex}
      totalCount={applicants.length}
      onNavigateNext={handleNext}
      onNavigatePrev={navigatePrev}
      canNavigatePrev={!loading && !error && currentIndex > 0}
      canNavigateNext={!error && hasNext}
      detailsPanel={
        <SponsorGradingDetails
          applicant={applicant}
          fields={fields}
          loading={loading || (!config && !applicant)}
        />
      }
      actionPanel={
        applicant ? (
          <SponsorGradingPanel
            key={applicant.id}
            applicant={applicant}
            canUseTeam={canUseTeam}
            notes={notes}
            notesLoading={notesLoading}
            myNote={myNote}
            saving={saving}
            onToggleStar={handleToggleStar}
            onToggleViewed={handleToggleViewed}
            onViewedAndNext={handleViewedAndNext}
            onSaveNote={(text) => void saveNote(text)}
          />
        ) : null
      }
      emptyState={
        <div className="flex h-full flex-col items-center justify-center gap-4">
          <p
            className="text-muted-foreground"
            role={error ? "alert" : undefined}
          >
            {error || "No applicants match these filters."}
          </p>
          {error && (
            <Button
              onClick={() => void fetchQueue(new URLSearchParams(queueKey))}
            >
              Retry
            </Button>
          )}
          <Button
            variant="outline"
            className="cursor-pointer"
            onClick={() => navigate(BACK_URL)}
          >
            <IconArrowLeft className="mr-1.5 h-4 w-4" />
            Back to Applicants
          </Button>
        </div>
      }
    />
  );
}
