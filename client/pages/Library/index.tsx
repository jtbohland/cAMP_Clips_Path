import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router";
import { useApiData } from "@/hooks/useApiData.js";
import { useApi } from "@/hooks/useApi.js";
import { useViewer } from "@/components/ViewerContext";
import ClipLibraryCard from "@/components/ClipLibraryCard";
import PairedClipCard from "@/components/PairedClipCard";
import ReactionBar from "@/components/ReactionBar";
import DailyFeedback from "@/components/DailyFeedback";
import type { ReactionCounts, UserReactions } from "@/components/ReactionBar";
import RegistrationForm from "@/components/RegistrationForm";
import MaintenancePage from "@/components/MaintenancePage";
import CampHeroBanner from "@/components/CampHeroBanner";
import CampLogo from "@/components/CampLogo";
import WelcomeModal from "@/components/WelcomeModal";

import TierUnlockModal from "@/components/TierUnlockModal";
import PacingModal from "@/components/PacingModal";
import AnchorFailureModal from "@/components/AnchorFailureModal";
import LightAnchorModal from "@/components/LightAnchorModal";
import TrailManifesto from "@/components/TrailManifesto";
import FirstAchievementModal from "@/components/FirstAchievementModal";
import LearnerCheckinModal from "@/components/LearnerCheckinModal";
import SummitInSightModal from "@/components/SummitInSightModal";
import FinalAchievementModal from "@/components/FinalAchievementModal";
import Week1Page from "@/components/week1/Week1Page";
import QuizReminderModal from "@/components/QuizReminderModal";
import {
  countWeekdays,
  countCompletedTopics,
  getTopicDaysBehind,
  getPacingTier,
  getMissedClips,
  getSummitDay,
  getAscentAdjustmentDay,
  isAfterDate,
  isDayBeforeSummitDay,
  isSameDay,
  computeUnifiedPacingPercent,
  getPacingStatusFromPercent,
  getApproachPacingTier,
  CLIPS_EXPECTED_BY_WEEKDAY,
  WEEK1_TOTAL_ITEMS,
  WEEK1_TOTAL_ITEMS_VP,
  WEEK1_WEEKDAYS_VP,
  getEffectiveClipTotal,
  getRoleTotalClips,
  isVelocityPromo,
} from "@/lib/pacing";
import { ACADEMY_TILES, isAcademyTileDone, countAcademyTilesDone, allAcademyTilesDone } from "@/lib/academyTiles";
import type { ApproachCatchUpItem } from "@/components/PacingModal";
import { calculatePatchProgress } from "@/lib/patchProgress";

function LoadingSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-6 max-w-4xl mx-auto w-full">
      <div className="h-10 w-48 bg-gray-100 rounded-lg animate-pulse" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-20 bg-gray-50 rounded-lg animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export default function LibraryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { viewer, setViewer, isLoading: viewerLoading, lookupError } = useViewer();
  const [showFinalAchievement, setShowFinalAchievement] = useState(false);
  const [showSummit, setShowSummit] = useState(false);
  const [tierUnlock, setTierUnlock] = useState<number | null>(null);
  const [showPacing, setShowPacing] = useState(false);
  const [showAnchorFailure, setShowAnchorFailure] = useState(false);
  const [showLightAnchor, setShowLightAnchor] = useState(false);
  const [showAnchorEscalated, setShowAnchorEscalated] = useState(false);
  const [showFirstAchievement, setShowFirstAchievement] = useState(false);
  const [firstAchievementData, setFirstAchievementData] = useState<{ earnedXp: number; earnedBadge: boolean }>({ earnedXp: 0, earnedBadge: false });
  const [showCheckin, setShowCheckin] = useState(false);
  const [showSummitInSight, setShowSummitInSight] = useState(false);
  const summitInSightNavigatedRef = useRef(false); // Suppresses re-trigger after "Back to Approach"
  const [checkinType, setCheckinType] = useState<"approach" | "week2" | "week3" | "summit">("approach");
  const [checkinAdminTest, setCheckinAdminTest] = useState(false);
  const [approachCompleteOverride, setApproachCompleteOverride] = useState<boolean | undefined>(undefined);
  const checkinTriggeredRef = useRef(false);
  const pacingShownRef = useRef(false);
  const firstAchievementCatchUpRef = useRef(false);

  // Tab state: "approach" (Week 1) vs "ascent" (existing clips)
  const initialTab = searchParams.get("tab") === "ascent" ? "ascent" : "approach";
  const [activeTab, setActiveTab] = useState<"approach" | "ascent">(initialTab);

  // Persist active tab so "Back to clips" returns to the correct tab
  useEffect(() => {
    sessionStorage.setItem("library_active_tab", activeTab);
  }, [activeTab]);

  // Admin "Test as New Learner" toggle for The Ascent tab
  const [ascentTestMode, setAscentTestMode] = useState(false);

  // Admin "Test as New SDR" — swaps viewer to a fresh SDR identity
  // Persist saved viewer in sessionStorage so HMR/code edits can't lose it
  // Use a code-mode-scoped key so it never bleeds into the deployed app
  const isEditorPreview = window.location.pathname.includes("code-mode");
  const SDR_SAVED_KEY = "sdr_test_saved_viewer";
  const VP_SAVED_KEY = "vp_test_saved_viewer";
  const [sdrTestMode, setSdrTestMode] = useState(() => {
    if (!isEditorPreview) {
      sessionStorage.removeItem(SDR_SAVED_KEY);
      sessionStorage.removeItem(VP_SAVED_KEY);
      return false;
    }
    return sessionStorage.getItem(SDR_SAVED_KEY) !== null;
  });

  // Admin "Test as Veloc. Promo"
  const [vpTestMode, setVpTestMode] = useState(() => {
    if (!isEditorPreview) return false;
    return sessionStorage.getItem(VP_SAVED_KEY) !== null;
  });

  // If sdrTestMode was restored from sessionStorage but AutoLookupViewer
  // already overwrote the viewer back to the real admin, re-apply SDR swap.
  // Conversely, if sdrTestMode is OFF but the viewer is the fake SDR test
  // identity (stale localStorage), force a re-lookup so we don't get stuck.
  useEffect(() => {
    if (sdrTestMode && viewer && viewer.role !== "SDR") {
      setViewer({
        id: "2b06d4e0-e581-4426-adb7-f6be7c60e4e4",
        email: "sdr-test@test.local",
        name: "SDR Test Viewer",
        role: "SDR",
        isAdmin: true,
      });
      localStorage.setItem("cliptracker_viewer", JSON.stringify(viewer));
    } else if (vpTestMode && viewer && viewer.role !== "SDR>Velocity Promo") {
      setViewer({
        id: "d729733e-1b91-46d5-a091-9501442438bf",
        email: "vp-test@test.local",
        name: "VP Test Viewer",
        role: "SDR>Velocity Promo",
        isAdmin: true,
        // Path Viewers stay view-only while previewing the Promo path
        isPathViewer: viewer.isPathViewer ?? false,
      });
      localStorage.setItem("cliptracker_viewer", JSON.stringify(viewer));
    } else if (!sdrTestMode && !vpTestMode && (viewer?.email === "sdr-test@test.local" || viewer?.email === "vp-test@test.local")) {
      const reloadKey = "test_stale_reload";
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, "1");
        localStorage.removeItem("cliptracker_viewer");
        window.location.reload();
      }
    }
  }, [sdrTestMode, vpTestMode, viewer?.role, viewer?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleSdrTest = useCallback(() => {
    if (sdrTestMode) {
      // Restore original admin viewer from sessionStorage
      const saved = sessionStorage.getItem(SDR_SAVED_KEY);
      if (saved) {
        try { setViewer(JSON.parse(saved)); } catch {}
        sessionStorage.removeItem(SDR_SAVED_KEY);
      }
      setSdrTestMode(false);
      setAscentTestMode(false);
    } else {
      // If "Test as New Learner" is on, turn it off first
      if (ascentTestMode) setAscentTestMode(false);
      // Save current viewer to sessionStorage and swap to SDR test identity
      sessionStorage.setItem(SDR_SAVED_KEY, JSON.stringify(viewer));
      setViewer({
        id: "2b06d4e0-e581-4426-adb7-f6be7c60e4e4",
        email: "sdr-test@test.local",
        name: "SDR Test Viewer",
        role: "SDR",
        isAdmin: true,
      });
      // Keep admin viewer in localStorage so a page refresh can't get stuck on SDR
      localStorage.setItem("cliptracker_viewer", JSON.stringify(viewer));
      setSdrTestMode(true);
    }
  }, [sdrTestMode, ascentTestMode, viewer, setViewer]);

  const handleToggleVpTest = useCallback(() => {
    if (vpTestMode) {
      const saved = sessionStorage.getItem(VP_SAVED_KEY);
      if (saved) {
        try { setViewer(JSON.parse(saved)); } catch {}
        sessionStorage.removeItem(VP_SAVED_KEY);
      }
      setVpTestMode(false);
      setAscentTestMode(false);
    } else {
      if (ascentTestMode) setAscentTestMode(false);
      if (sdrTestMode) {
        // Turn off SDR test first
        const savedSdr = sessionStorage.getItem(SDR_SAVED_KEY);
        if (savedSdr) sessionStorage.removeItem(SDR_SAVED_KEY);
        setSdrTestMode(false);
      }
      sessionStorage.setItem(VP_SAVED_KEY, JSON.stringify(viewer));
      setViewer({
        id: "d729733e-1b91-46d5-a091-9501442438bf",
        email: "vp-test@test.local",
        name: "VP Test Viewer",
        role: "SDR>Velocity Promo",
        isAdmin: true,
        // Path Viewers stay view-only while previewing the Promo path
        isPathViewer: viewer?.isPathViewer ?? false,
      });
      localStorage.setItem("cliptracker_viewer", JSON.stringify(viewer));
      setVpTestMode(true);
    }
  }, [vpTestMode, sdrTestMode, ascentTestMode, viewer, setViewer]);

  const { run: logClick } = useApi("LogPitchClick");
  const { run: trackLogin } = useApi("TrackLogin");
  const { run: trackModal } = useApi("TrackModalInteraction");

  // Fire-and-forget modal tracking helper
  const logModal = useCallback((modalType: string, action: string, metadata?: Record<string, unknown>) => {
    if (!viewer?.id) return;
    trackModal({ viewerId: viewer.id, modalType, action, metadata }).catch(() => {});
  }, [viewer?.id, trackModal]);

  // --- Reaction + Daily Feedback data ---
  const { data: reactionsData, refetch: refetchReactions } = useApiData(
    "GetReactions",
    { viewerId: viewer?.id ?? "" },
    { enabled: !!viewer?.id }
  );
  const { data: feedbackData, refetch: refetchFeedback } = useApiData(
    "GetDailyFeedback",
    { viewerId: viewer?.id ?? "" },
    { enabled: !!viewer?.id }
  );
  const { run: toggleReaction } = useApi("ToggleReaction");
  const { run: submitFeedback } = useApi("SubmitDailyFeedback");

  // Build lookup maps for reactions
  const reactionCountsMap = useMemo(() => {
    const map = new Map<string, ReactionCounts>();
    if (!reactionsData?.counts) return map;
    for (const row of reactionsData.counts) {
      const existing = map.get(row.lesson_key) ?? {};
      existing[row.emoji] = row.count;
      map.set(row.lesson_key, existing);
    }
    return map;
  }, [reactionsData?.counts]);

  const userReactionsMap = useMemo(() => {
    const map = new Map<string, UserReactions>();
    if (!reactionsData?.userReactions) return map;
    for (const row of reactionsData.userReactions) {
      if (!map.has(row.lesson_key)) map.set(row.lesson_key, new Set());
      map.get(row.lesson_key)!.add(row.emoji);
    }
    return map;
  }, [reactionsData?.userReactions]);

  // Build lookup map for feedback
  const feedbackMap = useMemo(() => {
    const map = new Map<string, { rating: string | null; usefulness: string | null }>();
    if (!feedbackData?.feedback) return map;
    for (const row of feedbackData.feedback) {
      map.set(row.day_key, { rating: row.rating, usefulness: row.usefulness });
    }
    return map;
  }, [feedbackData?.feedback]);

  const handleToggleReaction = useCallback(
    async (lessonKey: string, emoji: string) => {
      if (!viewer?.id) return;
      try {
        await toggleReaction({ viewerId: viewer.id, lessonKey, emoji });
        refetchReactions();
      } catch { /* silent */ }
    },
    [viewer?.id, toggleReaction, refetchReactions]
  );

  const handleSubmitFeedback = useCallback(
    async (dayKey: string, field: "rating" | "usefulness", value: string) => {
      if (!viewer?.id) return;
      try {
        await submitFeedback({ viewerId: viewer.id, dayKey, field, value });
        refetchFeedback();
      } catch { /* silent */ }
    },
    [viewer?.id, submitFeedback, refetchFeedback]
  );

  // Helper: build reaction + feedback slots for a given lesson/day key
  const buildReactionSlot = useCallback(
    (lessonKey: string) => (
      <ReactionBar
        lessonKey={lessonKey}
        counts={reactionCountsMap.get(lessonKey) ?? {}}
        userReactions={userReactionsMap.get(lessonKey) ?? new Set()}
        onToggle={handleToggleReaction}
      />
    ),
    [reactionCountsMap, userReactionsMap, handleToggleReaction]
  );

  const buildFeedbackSlot = useCallback(
    (dayKey: string) => {
      const fb = feedbackMap.get(dayKey);
      return (
        <DailyFeedback
          dayKey={dayKey}
          existingRating={fb?.rating ?? null}
          existingUsefulness={fb?.usefulness ?? null}
          onSubmit={handleSubmitFeedback}
        />
      );
    },
    [feedbackMap, handleSubmitFeedback]
  );

  // Track login — update last_login_at once per session
  useEffect(() => {
    if (!viewer?.id) return;
    const key = `login_tracked_${viewer.id}_${new Date().toLocaleDateString()}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    trackLogin({ viewerId: viewer.id }).catch(() => {});
  }, [viewer?.id, trackLogin]);
  const WHEEL_AND_DEAL_URL = "https://app.superblocks.com/code-mode/applications/fef97ebe-4fb9-401f-b97c-c52c1693b31b/";

  // Admin toolbar — shared between Approach & Ascent tabs
  const adminToolbar = (
    <div className="rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 space-y-2 mb-2">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-sm">🔧</span>
          <span className="text-xs font-semibold text-purple-900">Admin: Path Viewer</span>
          <span className="text-[10px] text-purple-500">Preview each learner path (view-only)</span>
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            onClick={() => {
              if (sdrTestMode) handleToggleSdrTest();
              if (vpTestMode) handleToggleVpTest();
              if (!ascentTestMode) setAscentTestMode(true);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
              ascentTestMode && !sdrTestMode && !vpTestMode
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-gray-600 border border-gray-300 hover:bg-gray-100"
            }`}
          >
            🐾 AE Path (15)
          </button>
          <button
            onClick={() => {
              if (vpTestMode) handleToggleVpTest();
              if (ascentTestMode) setAscentTestMode(false);
              if (!sdrTestMode) handleToggleSdrTest();
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
              sdrTestMode
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-gray-600 border border-gray-300 hover:bg-gray-100"
            }`}
          >
            👣 SDR Path (11)
          </button>
          <button
            onClick={() => {
              if (sdrTestMode) handleToggleSdrTest();
              if (ascentTestMode) setAscentTestMode(false);
              if (!vpTestMode) handleToggleVpTest();
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
              vpTestMode
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-gray-600 border border-gray-300 hover:bg-gray-100"
            }`}
          >
            🦅 Promo Path (7)
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => setPreviewMode("register")}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-purple-700 border border-purple-300 hover:bg-purple-100 transition-colors"
        >
          📝 Registration
        </button>
        <button
          onClick={() => navigate("/modal-museum")}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-purple-700 border border-purple-300 hover:bg-purple-100 transition-colors"
        >
          🖼️ Modal Museum
        </button>
        <select
          onChange={(e) => {
            if (e.target.value) {
              const val = e.target.value;
              if (val === "approach-complete" || val === "approach-incomplete") {
                setCheckinType("approach");
                setApproachCompleteOverride(val === "approach-complete");
              } else {
                setCheckinType(val as "week2" | "week3" | "summit");
                setApproachCompleteOverride(undefined);
              }
              setCheckinAdminTest(true);
              setShowCheckin(true);
              e.target.value = "";
            }
          }}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 cursor-pointer"
          defaultValue=""
        >
          <option value="" disabled>📧 Anchor Point Emails…</option>
          <option value="approach-complete">🚡 Approach (Complete)</option>
          <option value="approach-incomplete">🚡 Approach (Incomplete)</option>
          <option value="week2">🏕️ Week 2</option>
          <option value="week3">🧗 Week 3</option>
          <option value="summit">🏔️ Summit</option>
        </select>
      </div>
    </div>
  );

  // Path Viewer toolbar — view-only managers switch between their SDR path and the Promo path.
  // No registration preview, Modal Museum, or test emails.
  const pathViewerToolbar = (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 mb-2 flex items-center gap-3 flex-wrap">
      <div className="flex items-center gap-1.5">
        <span className="text-sm">👀</span>
        <span className="text-xs font-semibold text-indigo-900">Path Viewer</span>
        <span className="text-[10px] text-indigo-500">Explore each path (view-only)</span>
      </div>
      <div className="flex items-center gap-1.5 ml-auto">
        <button
          onClick={() => { if (vpTestMode) handleToggleVpTest(); }}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
            !vpTestMode
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-gray-600 border border-gray-300 hover:bg-gray-100"
          }`}
        >
          👣 SDR Path
        </button>
        <button
          onClick={() => { if (!vpTestMode) handleToggleVpTest(); }}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
            vpTestMode
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-gray-600 border border-gray-300 hover:bg-gray-100"
          }`}
        >
          🦅 Promo Path
        </button>
      </div>
    </div>
  );

  const handleWheelAndDeal = useCallback(() => {
    if (viewer?.id) logClick({ viewerId: viewer.id, pitchName: "Wheel & Deal" });
    window.open(WHEEL_AND_DEAL_URL, "_blank");
  }, [viewer?.id, logClick]);

  const CAMP_QUIZ_URL = "https://app.superblocks.com/code-mode/applications/11b66d3d-da48-45dd-b8fa-9f686d4ec72a";
  // Track quiz clicks locally so navigation checks work immediately (before API cache refreshes)
  const [localQuizClicks, setLocalQuizClicks] = useState<Set<string>>(new Set());
  const handleCampQuiz = useCallback((dayLabel?: string | null) => {
    const pitchName = dayLabel ? `cAMP Quiz::${dayLabel}` : "cAMP Quiz";
    if (viewer?.id) logClick({ viewerId: viewer.id, pitchName });
    // Track locally so quiz check doesn't re-trigger before API cache refreshes
    if (dayLabel) setLocalQuizClicks((prev) => new Set(prev).add(dayLabel));
    window.open(CAMP_QUIZ_URL, "_blank");
  }, [viewer?.id, logClick]);

  // Reachdesk Zoom clip (sort order 4) — tracked via localStorage
  const REACHDESK_ZOOM_URL = "https://amplitude.zoom.us/clips/share/1HnN8co4TT-XfIREH0ZodQ?pageType=web";
  const reachdeskStorageKey = viewer?.id ? `reachdesk_watched_${viewer.id}` : null;
  const [reachdeskWatched, setReachdeskWatched] = useState(() => {
    if (!reachdeskStorageKey) return false;
    return localStorage.getItem(reachdeskStorageKey) === "true";
  });
  const handleReachdeskWatch = useCallback(() => {
    if (viewer?.id) logClick({ viewerId: viewer.id, pitchName: "Reachdesk Zoom Clip" });
    window.open(REACHDESK_ZOOM_URL, "_blank");
    // Mark as watched — unlocks the Reachdesk report
    if (reachdeskStorageKey) {
      localStorage.setItem(reachdeskStorageKey, "true");
      setReachdeskWatched(true);
    }
    // Auto-navigate to the Reachdesk Ranger Report
    navigate("/report/reachdesk");
  }, [viewer?.id, logClick, reachdeskStorageKey, navigate]);

  // Deal Desk bonus clips (sort order 18 after Day 1 ICP split) — tracked via localStorage
  const bonus1StorageKey = viewer?.id ? `deal_desk_bonus1_watched_${viewer.id}` : null;
  const bonus2StorageKey = viewer?.id ? `deal_desk_bonus2_watched_${viewer.id}` : null;
  const [bonus1Watched, setBonus1Watched] = useState(() => {
    if (!bonus1StorageKey) return false;
    return localStorage.getItem(bonus1StorageKey) === "true";
  });
  const [bonus2Watched, setBonus2Watched] = useState(() => {
    if (!bonus2StorageKey) return false;
    return localStorage.getItem(bonus2StorageKey) === "true";
  });
  const handleBonusClip1Watch = useCallback(() => {
    navigate("/bonus-watch/support-case");
  }, [navigate]);
  const handleBonusClip1Review = useCallback(() => {
    navigate("/bonus-watch/support-case");
  }, [navigate]);
  const handleBonusClip2Watch = useCallback(() => {
    navigate("/bonus-watch/stage-65");
  }, [navigate]);
  const handleBonusClip2Review = useCallback(() => {
    navigate("/bonus-watch/stage-65");
  }, [navigate]);

  // Sync bonus clip watched state when viewer changes (e.g. coming back from BonusWatch page)
  useEffect(() => {
    if (bonus1StorageKey && localStorage.getItem(bonus1StorageKey) === "true") {
      setBonus1Watched(true);
    }
    if (bonus2StorageKey && localStorage.getItem(bonus2StorageKey) === "true") {
      setBonus2Watched(true);
    }
  }, [bonus1StorageKey, bonus2StorageKey]);

  // Preview params — only honored on in-editor navigation, NOT on initial page load.
  // On first load, strip test params from URL so "view deployed app" can never carry them.
  const isInitialLoad = useRef(true);
  const [previewMode, setPreviewMode] = useState<string | null>(null);

  useEffect(() => {
    const TEST_PARAMS = ["welcome", "register", "summit", "tier", "pacing"];
    const hasTestParams = TEST_PARAMS.some((p) => searchParams.get(p) === "test");

    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      // Strip test params on initial page load — don't process them
      if (hasTestParams) {
        const cleaned = new URLSearchParams(searchParams);
        TEST_PARAMS.forEach((p) => cleaned.delete(p));
        const cleanUrl = cleaned.toString()
          ? `${window.location.pathname}?${cleaned.toString()}`
          : window.location.pathname;
        window.history.replaceState({}, "", cleanUrl);
      }
      return;
    }

    // Subsequent navigations (editor preview) — honor test params
    if (searchParams.get("pacing") === "test") {
      setPreviewMode("pacing");
      setShowPacing(true);
    } else if (searchParams.get("tier") === "test") {
      setPreviewMode("tier");
      setTierUnlock(-1);
    } else if (searchParams.get("summit") === "test") {
      setPreviewMode("summit");
      setShowSummit(true);
    } else if (searchParams.get("register") === "test") {
      setPreviewMode("register");
    } else if (searchParams.get("welcome") === "test") {
      setPreviewMode("welcome");
    } else {
      setPreviewMode(null);
    }
  }, [searchParams]);

  const { data, loading } = useApiData(
    "GetClipLibrary",
    {
      viewerId: viewer?.id ?? "",
      roleOverride: vpTestMode ? "SDR>Velocity Promo" : sdrTestMode ? "SDR" : null,
      adminOverride: vpTestMode || sdrTestMode ? true : undefined,
    },
    { enabled: !!viewer?.id }
  );

  const { data: progressData } = useApiData(
    "GetLearnerProgress",
    { viewerId: viewer?.id ?? "" },
    { enabled: !!viewer?.id }
  );

  // Week 1 progress — needed for Approach completion indicator on Ascent pacing modals
  const { data: week1Data } = useApiData(
    "GetWeek1Progress",
    { viewerId: viewer?.id ?? "" },
    { enabled: !!viewer?.id }
  );

  // Pacing performance — shown on all daily modals
  const { data: pacingPerfData, loading: pacingPerfLoading } = useApiData(
    "GetPacingPerformance",
    {},
    { staleTime: 60_000 }
  );
  const pacingLearners = pacingPerfData?.learners ?? [];

  // Guard against SWR keepPreviousData leaking stale clips across
  // test-mode toggles. Content-based: VP first clip is sort 60, SDR/admin is 10.
  const isRealVP = viewer?.role === "SDR>Velocity Promo";
  const rawClips = useMemo(() => {
    const clips = data?.clips ?? [];
    if (!clips.length) return clips;
    const first = (clips[0] as any)?.sortOrder;
    if (vpTestMode && first !== 60) return [];
    if (!vpTestMode && !sdrTestMode && !isRealVP && first === 60) return [];
    return clips;
  }, [data, vpTestMode, sdrTestMode, isRealVP]);

  // In AE test mode, reset all clips to fresh state (all unlocked, none completed)
  const clips = useMemo(() => {
    if (!ascentTestMode) return rawClips;
    return rawClips.map((c: any) => ({
      ...c,
      unlocked: true,
      completed: false,
      xpEarned: 0,
      pausedElapsedSeconds: 0,
    }));
  }, [rawClips, ascentTestMode]);
  const totalTopicDays = useMemo(() => {
    const days = new Set(clips.filter((c: any) => !c.isLite).map((c: any) => c.dayLabel).filter(Boolean));
    return days.size;
  }, [clips]);
  // Lite clips don't count toward Ascent completion
  const officialClips = useMemo(() => clips.filter((c: any) => !c.isLite), [clips]);
  const ascentComplete = officialClips.length > 0 && officialClips.every((c: any) => c.completed);

  // A/B pair sort orders — updated after Phase 1 migration (×10 spacing)
  // Pairs: sorts 10+20 (Day 1), 80+90 (Day 7), 100+110 (Day 8), 140+150 (Day 11), 190+200 (Day 15)
  const AB_PAIRS: [number, number][] = [[10, 20], [40, 45], [50, 51], [55, 56], [80, 90], [100, 110], [140, 150], [190, 200]];
  const pairedSortOrders = new Set(AB_PAIRS.flat());

  // ── cAMP Quiz Reminder ──
  // quizClickedDays = API data + local clicks (merged so stale cache doesn't re-trigger)
  const quizClickedDays = useMemo(() => {
    const merged = new Set(data?.quizClickedDays ?? []);
    localQuizClicks.forEach((d) => merged.add(d));
    return merged;
  }, [data?.quizClickedDays, localQuizClicks]);

  // Ordered unique day labels from the clips (already renumbered for SDR/VP)
  const orderedDays = useMemo(() => {
    const seen: string[] = [];
    for (const c of clips) {
      const d = (c as any).dayLabel;
      if (d && !seen.includes(d)) seen.push(d);
    }
    return seen;
  }, [clips]);

  // State: when a quiz reminder is pending, store the missing day + the action to run after
  const [quizReminder, setQuizReminder] = useState<{
    missingDay: string;
    pendingAction: () => void;
  } | null>(null);

  /**
   * Intercept a navigation action (Watch / Gear click) and check whether
   * the previous day's quiz was clicked. If not, show the hard-gate modal
   * instead of navigating.
   *
   * Day 1 is always free (no previous day). From Day 2+ we check.
   */
  // Days containing an under-renovation clip (auto-completed) never gate the next day
  const renovationDayLabels = useMemo(
    () =>
      new Set<string>(
        clips
          .filter((c: any) => c.underRenovation === true && c.dayLabel)
          .map((c: any) => c.dayLabel as string)
      ),
    [clips]
  );

  const checkQuizAndNavigate = useCallback(
    (clipDayLabel: string | null | undefined, action: () => void) => {
      // Admins bypass quiz check entirely
      if (viewer?.isAdmin) {
        action();
        return;
      }
      if (!clipDayLabel) {
        action();
        return;
      }
      const dayIdx = orderedDays.indexOf(clipDayLabel);
      // Day 1 (index 0) is always free — no check needed
      if (dayIdx <= 0) {
        action();
        return;
      }
      const prevDay = orderedDays[dayIdx - 1];
      if (quizClickedDays.has(prevDay) || renovationDayLabels.has(prevDay)) {
        action();
        return;
      }
      // Previous day's quiz not clicked — show hard-gate modal
      setQuizReminder({ missingDay: prevDay, pendingAction: action });
    },
    [orderedDays, quizClickedDays, renovationDayLabels, viewer?.isAdmin]
  );

  // ── Pacing calculation ──
  const pacingInfo = useMemo(() => {
    if (!progressData?.ascentDay1 || clips.length === 0 || !week1Data) return null;
    const startDate = new Date(progressData.ascentDay1 + "T00:00:00");
    const today = new Date();
    const extensionDays = progressData.extensionDays ?? 0;
    const weekdaysElapsed = countWeekdays(startDate, today);
    // Effective weekdays = actual minus extension (extension pushes deadline forward)
    const effectiveWeekdaysElapsed = Math.max(0, weekdaysElapsed - extensionDays);
    // Count completed TOPICS (days where ALL clips are done) for pacing
    const sessionsCompleted = countCompletedTopics(
      clips.map((c: any) => ({ dayLabel: c.dayLabel, completed: c.completed }))
    );
    const role = viewer?.role ?? "AE";
    const summitDay = getSummitDay(startDate, extensionDays, role);
    const afterSummitDay = isAfterDate(summitDay);
    // Clip-level pacing: count individual completed clips (exclude lite clips)
    const clipsDone = clips.filter((c: any) => c.completed && !c.isLite).length;
    // Max sort order completed (for legacy exemptions)
    const maxSortDone = clips
      .filter((c: any) => c.completed)
      .reduce((max: number, c: any) => Math.max(max, c.sortOrder ?? 0), 0);
    const effectiveTotal = getEffectiveClipTotal(role, maxSortDone);
    // Approach items done — VP has no MEDDPICC/Challenger; only 4 academies + W&D
    const isVP = isVelocityPromo(role);
    const approachDone = (() => {
      if (!week1Data) return 0;
      const signoffs = new Set(week1Data.moduleSignoffs.map((s) => s.moduleKey));
      const screenshots = new Set(week1Data.academyScreenshots.map((s) => s.courseKey));
      const validSignoffs = isVP ? 0 : ['meddpicc', 'challenger'].filter(k => signoffs.has(k)).length;
      // Each Academy tile = 1 item; grandfathered if cAMP 101 already signed
      const validAcademies = countAcademyTilesDone(screenshots, signoffs.has('camp101'));
      const wdDone = week1Data.wdVerification ? 1 : 0;
      return validSignoffs + validAcademies + wdDone;
    })();
    const unifiedPercent = computeUnifiedPacingPercent(effectiveWeekdaysElapsed, approachDone, clipsDone, role, effectiveTotal);
    // Determine tier: past summit + incomplete → anchor_failure, all done → completed, else %-based
    let tier: ReturnType<typeof getPacingTier>;
    const approachTotal = isVP ? WEEK1_TOTAL_ITEMS_VP : WEEK1_TOTAL_ITEMS;
    const allClipsDone = clipsDone >= effectiveTotal && approachDone >= approachTotal;
    // Confirmed completers are locked forever (Summit email sent, or grand finale
    // shown with their path done). Never recalculate them into a failing tier.
    const serverClipsDone = progressData.clipsCompleted ?? 0;
    const confirmedCompleter = serverClipsDone > 0 && (
      progressData.summitCheckinSent === true ||
      (week1Data.firstAchievementShown === true && serverClipsDone >= effectiveTotal - 1)
    );
    if (allClipsDone || confirmedCompleter) {
      tier = "completed";
    } else if (afterSummitDay) {
      tier = "anchor_failure";
    } else if (effectiveWeekdaysElapsed <= 1) {
      // Day 1: no pacing signal — they just started
      tier = "summit_bound";
    } else if (effectiveWeekdaysElapsed <= (isVP ? WEEK1_WEEKDAYS_VP : 5)) {
      // Approach week: use items-behind scale, not harsh % brackets.
      // Approach is self-paced — the daily schedule is aspirational.
      // getApproachPacingTier maxes out at avalanche_warning (never anchor_failure during Approach).
      tier = getApproachPacingTier(approachDone, effectiveWeekdaysElapsed, role);
    } else {
      // Ascent (Day 6+): full unified % brackets
      tier = getPacingStatusFromPercent(unifiedPercent);
      // "Anchor Failure" means Summit Day was missed — it must never fire before
      // Summit Day. Below 50% pace before then = strongest regular warning.
      if (tier === "anchor_failure") tier = "avalanche_warning";
    }
    const daysBehind = getTopicDaysBehind(sessionsCompleted, effectiveWeekdaysElapsed, role);
    const missedClips = getMissedClips(
      clips.map((c: any) => ({
        sortOrder: c.sortOrder,
        weekNumber: c.weekNumber,
        dayLabel: c.dayLabel,
        title: c.title,
        completed: c.completed,
      })),
      effectiveWeekdaysElapsed,
      role
    );
    const incompleteSessions = totalTopicDays - sessionsCompleted;
    const adjustmentDay = getAscentAdjustmentDay(summitDay, incompleteSessions);
    const afterAdjustmentDay = isAfterDate(adjustmentDay);
    const dayBeforeSummit = isDayBeforeSummitDay(summitDay);
    const summitDayIsToday = isSameDay(summitDay);
    return {
      tier, daysBehind, clipsCompleted: sessionsCompleted, weekdaysElapsed: effectiveWeekdaysElapsed, missedClips, summitDay,
      startDate, adjustmentDay, afterSummitDay, afterAdjustmentDay, dayBeforeSummit,
      summitDayIsToday, incompleteSessions,
    };
  }, [progressData, clips, week1Data, totalTopicDays]);

  // --- Approach completion status for Ascent pacing modals ---
  const approachStatus = useMemo(() => {
    // Legacy learners: approach is automatically complete (they skipped it)
    if (week1Data?.isLegacyLearner) return { complete: true, catchUpItems: [] as ApproachCatchUpItem[] };
    if (!week1Data) return null;

    const { moduleSignoffs, academyScreenshots, wdVerification } = week1Data;
    const signoffs = new Set(moduleSignoffs.map((s) => s.moduleKey));
    const screenshots = new Set(academyScreenshots.map((s) => s.courseKey));
    const wdDone = !!wdVerification;
    const role = viewer?.role ?? "AE";
    const vpPath = isVelocityPromo(role);

    // Academy tiles — grandfathered (original single-course rule) once cAMP 101 is signed
    const grandfathered = signoffs.has("camp101");
    const academiesDone = allAcademyTilesDone(screenshots, grandfathered);

    // VP Approach: 4 academies + W&D = 5 items (no MEDDPICC/Challenger/cAMP101)
    const allDone = vpPath
      ? (academiesDone && wdDone)
      : (signoffs.has("meddpicc") && signoffs.has("camp101") && signoffs.has("challenger")
        && academiesDone
        && wdDone);

    if (allDone) return { complete: true, catchUpItems: [] as ApproachCatchUpItem[] };

    // Build incomplete items list
    const items: ApproachCatchUpItem[] = [];
    if (!vpPath && !signoffs.has("meddpicc")) items.push({ emoji: "✍🏽", label: "MEDDPICC sign-off" });
    for (const tile of ACADEMY_TILES) {
      if (!isAcademyTileDone(tile, screenshots, grandfathered)) items.push({ emoji: "🎓", label: `Academy: ${tile.label}` });
    }
    if (!vpPath && !signoffs.has("camp101")) items.push({ emoji: "✍🏽", label: "cAMP 101 sign-off" });
    if (!vpPath && !signoffs.has("challenger")) items.push({ emoji: "✍🏽", label: "Challenger sign-off" });
    if (!wdDone) items.push({ emoji: "🎡", label: "Wheel & Deal" });
    return { complete: false, catchUpItems: items };
  }, [week1Data, viewer]);

  // ── Today's Patch Progress ──
  const patchProgress = useMemo(() => {
    if (!pacingInfo || !progressData || clips.length === 0) return null;
    // Find the next uncompleted clip's sort order
    const nextClip = clips.find((c: any) => !c.completed && c.unlocked);
    const nextClipSortOrder = nextClip ? (nextClip as any).sortOrder : null;
    const earnedBadgeIds = new Set((progressData.badges ?? []).map((b: any) => b.badgeId));
    // Determine path key from viewer role
    const role = viewer?.role ?? "";
    const pathKey = role === "SDR"
      ? "SDR" as const
      : role.includes("Promo")
      ? "Promo" as const
      : "AE" as const;
    return calculatePatchProgress({
      nextClipSortOrder,
      earnedBadgeIds,
      isLegacyLearner: !!week1Data?.isLegacyLearner,
      pacingTier: pacingInfo.tier,
      weekdaysElapsed: pacingInfo.weekdaysElapsed,
      pathKey,
      totalClips: clips.length,
    });
  }, [clips, progressData, pacingInfo, week1Data, viewer?.role]);

  // Summit Reached requires ALL Ascent clips AND ALL Approach items complete
  const allCompleted = ascentComplete && approachStatus?.complete === true;

  // Gate: ALL data must be loaded before any modal logic runs
  const dataReady = !!viewer && !!data && !!progressData && !!week1Data;

  // ── Layer 4: Near-complete session recovery ──
  // If the learner closed the tab at ≥85% watched + all markers answered,
  // PauseSession saved phase="near_complete". Show a toast nudging them
  // to resume — the Watch page's auto-end logic will handle the rest.
  const nearCompleteHandledRef = useRef(false);
  useEffect(() => {
    if (!dataReady || nearCompleteHandledRef.current) return;
    const nearCompleteClip = clips.find((c: any) => c.pausedPhase === "near_complete" && !c.completed);
    if (nearCompleteClip) {
      nearCompleteHandledRef.current = true;
      const clipTitle = (nearCompleteClip as any).title?.replace(/^[^a-zA-Z]*/, "").trim() || "your clip";
      toast.info(
        `🎬 You were almost done with "${clipTitle}" — tap to see your Ranger Report!`,
        {
          duration: 12000,
          action: {
            label: "Resume",
            onClick: () => navigate(`/watch/${(nearCompleteClip as any).id}?source=library`),
          },
        }
      );
    }
  }, [dataReady, clips, navigate]);

  // Auto-trigger Tier Unlock — only after all data ready
  useEffect(() => {
    if (!dataReady || previewMode === "tier") return;
    const currentTierNum = progressData!.tier.tier;
    const storageKey = `tier_celebrated_${viewer!.id}`;
    const stored = localStorage.getItem(storageKey);
    if (stored === null) {
      // First encounter — seed with current tier, no retroactive celebration
      localStorage.setItem(storageKey, String(currentTierNum));
      return;
    }
    const lastCelebrated = parseInt(stored, 10);
    if (currentTierNum > lastCelebrated && tierUnlock === null) {
      setTierUnlock(currentTierNum);
    }
  }, [dataReady, previewMode, progressData, viewer, tierUnlock]);

  // ── Determine which anchor modal to show (when tier is anchor_failure) ──
  const showAnchorModal = useCallback((vi: typeof viewer, pi: NonNullable<typeof pacingInfo>) => {
    const anchorSlackKey = `anchor_failure_slack_sent_${vi!.id}`;
    const adjustmentDeadlineKey = `anchor_adjustment_deadline_${vi!.id}`;
    const adjustmentSlackKey = `anchor_adjustment_slack_sent_${vi!.id}`;

    const anchorSlackSent = localStorage.getItem(anchorSlackKey) === "true";
    const adjustmentSlackSent = localStorage.getItem(adjustmentSlackKey) === "true";

    // Freeze the adjustment deadline the first time anchor failure triggers
    if (!localStorage.getItem(adjustmentDeadlineKey) && pi.adjustmentDay) {
      localStorage.setItem(adjustmentDeadlineKey, pi.adjustmentDay.toISOString());
    }

    // Read stored adjustment day (frozen from first trigger)
    const storedAdjStr = localStorage.getItem(adjustmentDeadlineKey);
    const storedAdjDay = storedAdjStr ? new Date(storedAdjStr) : pi.adjustmentDay;
    const afterAdj = storedAdjDay ? isAfterDate(storedAdjDay) : false;

    if (!anchorSlackSent) {
      setShowAnchorFailure(true);           // #1 — first time, requires Slack
      logModal("anchor_failure", "shown");
    } else if (afterAdj && !adjustmentSlackSent) {
      setShowAnchorEscalated(true);         // #2 — escalated, missed adjustment deadline
      logModal("anchor_escalated", "shown");
    } else {
      setShowLightAnchor(true);             // Daily reminder
      logModal("light_anchor", "shown");
    }
  }, [logModal]);

  // Auto-trigger Pacing / Anchor / Summit in Sight — once per calendar day
  // The pacing ladder is one system: summit_bound → … → avalanche_warning → anchor_failure.
  // When tier is anchor_failure, we dispatch the appropriate anchor modal instead of PacingModal.
  // When all Ascent clips are done but Approach is incomplete → Summit in Sight modal.
  useEffect(() => {
    if (!dataReady || !pacingInfo || previewMode === "pacing") return;
    if (viewer?.isAdmin) return; // Admins bypass pacing entirely
    if (pacingShownRef.current) return;
    if (showSummit || tierUnlock !== null) return; // don't stack modals
    // Don't fire pacing if FirstAchievement catch-up will take over the render
    // (FirstAchievement is a full-page early return — pacing overlay would never paint)
    if (week1Data?.week1UnlockedAt && !week1Data?.firstAchievementShown && !week1Data?.isLegacyLearner) return;

    const storageKey = `pacing_shown_${viewer!.id}`;
    const dismissKey = `pacing_dismissed_${viewer!.id}`;
    const todayStr = new Date().toLocaleDateString();
    const lastDismissed = localStorage.getItem(dismissKey);

    if (lastDismissed !== todayStr) {
      // Day 1: no pacing modal at all — let learners explore first
      if (pacingInfo.weekdaysElapsed <= 1) return;

      pacingShownRef.current = true;
      // NOTE: localStorage is set on DISMISS, not here — if the modal never renders
      // (e.g. another modal takes priority), it will retry on next page load

      if (pacingInfo.tier === "anchor_failure") {
        showAnchorModal(viewer, pacingInfo);
        localStorage.setItem(dismissKey, todayStr); // Anchor modals have their own dismiss tracking
      } else {
        setShowPacing(true);
        logModal("pacing", "shown", { tier: pacingInfo.tier });
      }
    }
  }, [dataReady, pacingInfo, showSummit, tierUnlock, previewMode, viewer, showAnchorModal, ascentComplete, approachStatus, week1Data]);

  // visibilitychange — re-trigger pacing/anchor modal for stale tabs (new day)
  useEffect(() => {
    if (!dataReady || !viewer) return;
    if (viewer.isAdmin) return; // Admins bypass pacing entirely

    const handleVisibility = () => {
      if (document.hidden) return;
      // Don't fire if FirstAchievement catch-up will take over
      if (week1Data?.week1UnlockedAt && !week1Data?.firstAchievementShown && !week1Data?.isLegacyLearner) return;
      const dismissKey = `pacing_dismissed_${viewer.id}`;
      const todayStr = new Date().toLocaleDateString();
      const lastDismissed = localStorage.getItem(dismissKey);
      if (lastDismissed !== todayStr && pacingInfo && !showSummit && tierUnlock === null) {
        // Day 1: no pacing modal at all — let learners explore first
        if (pacingInfo.weekdaysElapsed <= 1) return;
        if (pacingInfo.tier === "anchor_failure") {
          showAnchorModal(viewer, pacingInfo);
          localStorage.setItem(dismissKey, todayStr);
        } else {
          setShowPacing(true);
          logModal("pacing", "shown", { tier: pacingInfo.tier });
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [dataReady, viewer, pacingInfo, showSummit, tierUnlock, showAnchorModal, logModal, ascentComplete, approachStatus, week1Data]);

  // Auto-trigger Summit flow — only after all data ready
  // Two paths:
  //   A) Ascent ✅ + Approach ❌ → Summit in Sight (hard gate, fires every load)
  //   B) Ascent ✅ + Approach ✅ → Final Achievement → Grand Finale
  useEffect(() => {
    if (!dataReady || previewMode === "tier") return;
    if (!ascentComplete) return; // Ascent must be done for either path
    if (viewer?.isAdmin) return;

    // Path A: Ascent done, Approach incomplete → Summit in Sight (hard gate)
    if (approachStatus?.complete === false) {
      // Fire every load — unless learner just clicked "Back to Approach" (ref suppresses until tab switch completes)
      if (!showSummitInSight && !showFinalAchievement && !showSummit && !summitInSightNavigatedRef.current) {
        setShowSummitInSight(true);
        logModal("summit_in_sight", "shown");
      }
      return;
    }

    // Path B: allCompleted (Ascent ✅ + Approach ✅) → Final Achievement → Grand Finale
    const key = `summit_dismissed_${viewer!.id}`;
    const stored = localStorage.getItem(key);

    // Self-healing: if DB says no summit email was sent but localStorage
    // says dismissed, reset localStorage so the modal fires again.
    if (stored === "true" && allCompleted && progressData && !progressData.summitCheckinSent) {
      localStorage.setItem(key, "false");
      // Fall through to show the modal below
    } else if (stored === null) {
      // First encounter — seed based on current completion state
      localStorage.setItem(key, allCompleted ? "true" : "false");
      return;
    } else if (stored === "true") {
      return; // Already dismissed AND summit email confirmed sent
    }

    // Not dismissed + all completed = show Final Achievement
    if (allCompleted && !showFinalAchievement && !showSummit) {
      setShowFinalAchievement(true);
    }
  }, [dataReady, ascentComplete, allCompleted, approachStatus, showFinalAchievement, showSummit, showSummitInSight, previewMode, viewer, progressData, logModal]);

  // (Anchor failure detection is now handled by the unified pacing trigger above —
  //  getPacingTier returns "anchor_failure" when past summit day + incomplete)

  // ── Role-aware Wheel & Deal sort orders ──
  // AE Days 3, 6, 9, 11 → sorts 40, 70, 120, 140
  // SDR Days 3, 6, 9, 11 → sorts 40, 70, 120, 160 (SDR Day 11 = Customer Stories)
  const wheelAndDealSortOrders = useMemo(() => {
    const role = viewer?.role ?? "AE";
    if (role === "SDR>Velocity Promo") return new Set([130, 180]);
    if (role === "SDR") return new Set([40, 70, 120, 160]);
    return new Set([40, 70, 120, 140]);
  }, [viewer?.role]);

  const TIME_NOTE = "These times are approximate and reflect course + video durations, plus ~20 minutes per day for quizzes. They do not include any extra time you spend reading or reviewing linked resources.";
  const isSDRViewer = viewer?.role === "SDR";
  const isVPViewer = viewer?.role === "SDR>Velocity Promo";

  const WEEK_META: Record<number, { emoji: string; title: string; time: string; note: string }> = isVPViewer
    ? {
        2: {
          emoji: "🥾",
          title: "Core Revenue Operations",
          time: "⏱ Total: ~5h | Daily average: ~1h per day",
          note: TIME_NOTE,
        },
        3: {
          emoji: "🏞️",
          title: "Deal Execution & Cross-Functional",
          time: "⏱ Total: ~3h | 2 session days",
          note: TIME_NOTE,
        },
      }
    : isSDRViewer
    ? {
        2: {
          emoji: "🥾",
          title: "Building Your Pipeline Foundations",
          time: "⏱ Total: 7h 40m | Daily average: ~1h 32m per day",
          note: TIME_NOTE,
        },
        3: {
          emoji: "🏞️",
          title: "Sharpening Your Competitive & Discovery Skills",
          time: "⏱ Total: 6h 21m | Daily average: ~1h 16m per day",
          note: TIME_NOTE,
        },
        4: {
          emoji: "🧗🏻‍♂️",
          title: "Closing the Loop",
          time: "⏱ Total: ~2h | 2 session days",
          note: TIME_NOTE,
        },
      }
    : {
        2: {
          emoji: "🥾",
          title: "Building Your Revenue Engine Foundations",
          time: "⏱ Total: 7h 33m | Daily average: ~1h 31m per day",
          note: TIME_NOTE,
        },
        3: {
          emoji: "🏞️",
          title: "Designing & Winning Strategic Deals",
          time: "⏱ Total: 7h 16m | Daily average: ~1h 27m per day",
          note: TIME_NOTE,
        },
        4: {
          emoji: "🧗🏻‍♂️",
          title: "Executing, Governing & Scaling Deals",
          time: "⏱ Total: 9h 55m | Daily average: ~2h per day",
          note: TIME_NOTE,
        },
      };

  const weekGroups = useMemo(() => {
    const grouped = new Map<number, typeof clips>();
    for (const clip of clips) {
      const wk = (clip as any).weekNumber ?? 0;
      if (!grouped.has(wk)) grouped.set(wk, []);
      grouped.get(wk)!.push(clip);
    }
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a - b)
      .map(([weekNum, weekClips]) => {
        const meta = WEEK_META[weekNum];
        const allLocked = weekClips.every((c: any) => !c.unlocked);
        const completedCount = weekClips.filter((c: any) => c.completed).length;
        return {
          weekNum,
          label: weekNum > 0 ? `Week ${weekNum}` : "Other",
          emoji: meta?.emoji ?? "📦",
          title: meta?.title ?? null,
          time: meta?.time ?? null,
          note: meta?.note ?? null,
          clips: weekClips,
          allLocked,
          completedCount,
        };
      });
  }, [clips]);

  // ── First Achievement catch-up — for learners who unlocked Ascent but never saw the modal ──
  useEffect(() => {
    if (!dataReady || !week1Data || firstAchievementCatchUpRef.current) return;
    if (showFirstAchievement || showCheckin || showSummit || tierUnlock !== null) return;
    if (viewer?.isAdmin) return;
    // Only fire if Ascent is unlocked but modal was never shown
    if (!week1Data.week1UnlockedAt || week1Data.firstAchievementShown) return;
    // Legacy learners don't get the First Achievement modal
    if (week1Data.isLegacyLearner) return;
    // If the learner already has Ascent clip progress, they're past the transition —
    // don't re-fire the modal (prevents re-setting first_achievement_shown after an intentional reset)
    const hasAscentProgress = clips.some((c: any) => c.completed || c.pausedPhase);
    if (hasAscentProgress) return;

    firstAchievementCatchUpRef.current = true;
    setFirstAchievementData({
      earnedXp: week1Data.approachXp,
      earnedBadge: week1Data.approachBadge,
    });
    setShowFirstAchievement(true);
    logModal("first_achievement", "shown", { source: "catch_up" });
  }, [dataReady, week1Data, showFirstAchievement, showCheckin, showSummit, tierUnlock, viewer, logModal]);

  // ── Auto-trigger Anchor Point check-ins (persistent — re-fires on every load until sent) ──
  // Uses dynamic week boundaries from the actual clips array so it works for all paths
  // (AE, SDR, Promo) regardless of clip count or week distribution.
  useEffect(() => {
    if (!dataReady || !progressData || checkinTriggeredRef.current) return;
    if (showSummit || showFinalAchievement || showFirstAchievement || tierUnlock !== null || showCheckin) return;
    if (viewer?.isAdmin) return; // admins use the Test Check-In dropdown instead
    if (!clips || clips.length === 0) return;

    // Approach check-in: fires ONLY after Approach is complete (all 7 items) or force-unlocked.
    // This is the persistent safety net — the primary trigger is the callback from
    // FirstAchievement dismiss (earned) or Oh Deer dismiss (Day 8+ auto-unlock).
    // This auto-trigger re-fires on every Library load until the learner sends it,
    // preventing access to Week 2 clips (modal has no close button).
    if (
      progressData.ascentDay1 &&
      !progressData.approachCheckinSentAt &&
      !week1Data?.isLegacyLearner &&
      (approachStatus?.complete || !!week1Data?.week1UnlockedAt)
    ) {
      checkinTriggeredRef.current = true;
      setCheckinType("approach");
      setShowCheckin(true);
      logModal("checkin_approach", "shown");
      return;
    }

    // ── Dynamic week-boundary triggers ──
    // Group clips by weekNumber and check if ALL clips in each week are completed
    const weekMap = new Map<number, { total: number; done: number }>();
    for (const c of clips as any[]) {
      const w = c.weekNumber as number;
      if (!weekMap.has(w)) weekMap.set(w, { total: 0, done: 0 });
      const entry = weekMap.get(w)!;
      entry.total++;
      if (c.completed) entry.done++;
    }

    const allClipsDone = Array.from(weekMap.values()).every(w => w.done >= w.total);
    const weeks = Array.from(weekMap.keys()).sort((a, b) => a - b);
    // weeks are typically [2, 3, 4] for AE/SDR, or [2, 3] for VP (after renumbering)

    const weekAllDone = (wk: number) => {
      const entry = weekMap.get(wk);
      return entry ? entry.done >= entry.total : false;
    };

    // Summit anchor point: ALL clips done + Approach done + summit not yet sent
    // (If Approach is NOT done, the Summit in Sight gate handles it — not here)
    if (
      allClipsDone &&
      !progressData.summitCheckinSent &&
      approachStatus?.complete
    ) {
      checkinTriggeredRef.current = true;
      setCheckinType("summit");
      setShowCheckin(true);
      logModal("checkin_summit", "shown");
      return;
    }

    // Work backwards through weeks — fire the HIGHEST unsent anchor point.
    // This handles the case where a learner blew through multiple weeks between visits.
    // Week 4 anchor = week3 check-in (AE/SDR only — VP has no week 4)
    if (weeks.includes(4) && weekAllDone(4) && !progressData.week3CheckinSentAt) {
      // Legacy learners who were already past this week skip backlogged anchors
      if (week1Data?.isLegacyLearner && progressData.week3CheckinSentAt === null && weekAllDone(4)) {
        // Let them through — they'll hit summit trigger instead
      } else {
        checkinTriggeredRef.current = true;
        setCheckinType("week3");
        setShowCheckin(true);
        logModal("checkin_week3", "shown");
        return;
      }
    }

    // Week 3 done = week2 check-in for paths with week 4 (AE/SDR)
    // OR week3 check-in for VP (who only has weeks 2-3)
    if (weeks.length >= 2) {
      const secondWeek = weeks[1]; // Week 3 for AE/SDR/VP
      if (weekAllDone(secondWeek)) {
        // For VP (only 2 weeks): completing Week 3 = Week 3 anchor (last week before summit)
        if (weeks.length === 2 && !progressData.week3CheckinSentAt) {
          checkinTriggeredRef.current = true;
          setCheckinType("week3");
          setShowCheckin(true);
          logModal("checkin_week3", "shown");
          return;
        }
        // For AE/SDR (3 weeks): completing Week 3 = Week 2 anchor
        if (weeks.length >= 3 && !progressData.week2CheckinSentAt) {
          if (week1Data?.isLegacyLearner && weekAllDone(weeks[2])) {
            // Legacy learner already past Week 3 — skip backlogged Week 2
          } else {
            checkinTriggeredRef.current = true;
            setCheckinType("week2");
            setShowCheckin(true);
            logModal("checkin_week2", "shown");
            return;
          }
        }
      }
    }

    // Week 2 done = week2 check-in for VP (VP's first week of Ascent)
    if (weeks.length === 2 && weekAllDone(weeks[0]) && !progressData.week2CheckinSentAt) {
      checkinTriggeredRef.current = true;
      setCheckinType("week2");
      setShowCheckin(true);
      logModal("checkin_week2", "shown");
      return;
    }

    // First week done (Week 2 in AE/SDR) = week2 check-in
    if (weeks.length >= 3 && weekAllDone(weeks[0]) && !progressData.week2CheckinSentAt) {
      if (week1Data?.isLegacyLearner && weekAllDone(weeks[1])) {
        // Legacy learner already past — skip
      } else {
        checkinTriggeredRef.current = true;
        setCheckinType("week2");
        setShowCheckin(true);
        logModal("checkin_week2", "shown");
        return;
      }
    }
  }, [dataReady, progressData, showSummit, showFinalAchievement, showFirstAchievement, tierUnlock, showCheckin, viewer, approachStatus, week1Data, clips]);

  // ──────────────────── RENDER GATES ────────────────────
  // 1. Viewer still loading → skeleton
  if (viewerLoading) {
    return <LoadingSkeleton />;
  }

  // 2. No viewer + API error → maintenance page (DB unreachable, don't show registration)
  if (!viewer && lookupError) {
    return <MaintenancePage />;
  }

  // 3. No viewer + no error → genuinely new user → registration
  if (!viewer) {
    return <RegistrationForm />;
  }

  // 3b. SME viewer → redirect to Ascent Audit landing page
  if (viewer.role === "SME") {
    navigate("/audit", { replace: true });
    return null;
  }

  // 4. Data still loading → skeleton (prevents ANY modal from rendering prematurely)
  if (!dataReady) {
    return <LoadingSkeleton />;
  }

  // 4. Preview overrides (admin only — never affects real users, even if params leak to deployed URL)
  if (viewer.isAdmin && previewMode === "register") return (
    <div className="relative">
      <button
        onClick={() => setPreviewMode(null)}
        className="fixed top-4 right-4 z-[60] w-8 h-8 rounded-full bg-gray-800/80 text-white hover:bg-gray-900 flex items-center justify-center text-lg shadow-lg transition-colors"
        title="Close preview"
      >
        ×
      </button>
      <RegistrationForm />
    </div>
  );
  if (viewer.isAdmin && previewMode === "welcome") {
    return <WelcomeModal viewerId={viewer.id} onDismiss={() => {}} />;
  }
  if (viewer.isAdmin && previewMode === "pacing" && pacingInfo) {
    return (
      <div className="h-full" style={{ backgroundColor: "#ECFDF5" }}>
        <PacingModal
          tier={pacingInfo.tier}
          daysBehind={pacingInfo.daysBehind}
          clipsCompleted={pacingInfo.clipsCompleted}
          totalClips={totalTopicDays}
          weekdaysElapsed={pacingInfo.weekdaysElapsed}
          missedClips={pacingInfo.missedClips}
          summitDay={pacingInfo.summitDay}
          isDayBeforeSummit={pacingInfo.dayBeforeSummit}
          isSummitDay={pacingInfo.summitDayIsToday}
          approachComplete={approachStatus?.complete}
          approachCatchUpItems={approachStatus?.catchUpItems}
          patchPills={patchProgress?.pills}
          patchBestCaseXp={patchProgress?.bestCaseXp}
          pacingLearners={pacingLearners}
          pacingLoading={pacingPerfLoading}
          currentViewerId={viewer.id}
          onDismiss={() => setShowPacing(false)}
        />
      </div>
    );
}

  // ──────────────────── MODALS (only when dataReady) ────────────────────

  // Summit in Sight — hard gate: Ascent done but Approach incomplete
  // Fires INSTEAD of Final Achievement. Learner must complete Approach first.
  if (showSummitInSight && approachStatus && !approachStatus.complete && previewMode !== "tier") {
    return (
      <SummitInSightModal
        catchUpItems={approachStatus.catchUpItems}
        summitDay={pacingInfo?.summitDay}
        totalTopicDays={totalTopicDays}
        onGoToApproach={() => {
          summitInSightNavigatedRef.current = true;
          setShowSummitInSight(false);
          setActiveTab("approach");
        }}
        onDismiss={() => {
          // Backdrop click or close — also navigate to Approach (the only valid action)
          summitInSightNavigatedRef.current = true;
          logModal("summit_in_sight", "dismissed");
          setShowSummitInSight(false);
          setActiveTab("approach");
        }}
      />
    );
  }

  // Final Achievement — fires after ALL clips + Approach done, BEFORE Grand Finale
  if (showFinalAchievement && previewMode !== "tier") {
    return (
      <FinalAchievementModal
        viewerId={viewer.id}
        onDismiss={() => {
          setShowFinalAchievement(false);
          setShowSummit(true); // proceed to Grand Finale
        }}
      />
    );
  }

  // Summit celebration — opens merged LearnerCheckinModal with celebrate step
  if (showSummit && previewMode !== "tier") {
    return (
      <LearnerCheckinModal
        viewerId={viewer.id}
        checkinType="summit"
        onClose={() => {
          setShowSummit(false);
          setShowFinalAchievement(false); // Belt-and-suspenders: clear both gates
          if (previewMode !== "summit") {
            localStorage.setItem(`summit_dismissed_${viewer.id}`, "true");
          }
        }}
      />
    );
  }

  // Tier unlock modal
  if (tierUnlock !== null) {
    const tier = progressData!.tier;
    const nextTier = progressData!.nextTier;
    const xpNeeded = nextTier ? nextTier.xpMin - progressData!.totalXp : null;
    return (
      <TierUnlockModal
        tierName={tier.name}
        tierEmoji={tier.emoji}
        totalXp={progressData!.totalXp}
        leaderboardRank={progressData!.leaderboardRank}
        nextTierName={nextTier?.name ?? null}
        nextTierEmoji={nextTier?.emoji ?? null}
        xpToNextTier={xpNeeded}
        onDismiss={() => {
          logModal("tier_unlock", "dismissed", { tier: tier.name });
          setTierUnlock(null);
          if (previewMode !== "tier") {
            localStorage.setItem(`tier_celebrated_${viewer.id}`, String(tier.tier));
          }
        }}
      />
    );
  }

  // First Achievement modal — Approach → Ascent transition
  if (showFirstAchievement) {
    return (
      <FirstAchievementModal
        viewerId={viewer.id}
        earnedXp={firstAchievementData.earnedXp}
        earnedBadge={firstAchievementData.earnedBadge}
        onDismiss={() => {
          setShowFirstAchievement(false);
          // After dismissing First Achievement, trigger Approach check-in if not yet sent
          if (progressData && !progressData.approachCheckinSentAt && !week1Data?.isLegacyLearner && !viewer?.isAdmin) {
            setCheckinType("approach");
            setShowCheckin(true);
          }
        }}
      />
    );
  }

  // ──────────────────── MAIN LIBRARY VIEW ────────────────────
  return (
    <>
    {/* Learner Check-In Modal — overlay on top of library */}
    {showCheckin && (
      <div className="fixed inset-0 z-50">
        <LearnerCheckinModal
          viewerId={viewer!.id}
          checkinType={checkinType}
          onClose={() => { setShowCheckin(false); setCheckinAdminTest(false); setApproachCompleteOverride(undefined); }}
          onSent={() => {
            setShowCheckin(false);
            setCheckinAdminTest(false);
            setApproachCompleteOverride(undefined);
            logModal(`checkin_${checkinType}`, "sent");
            toast.success("Check-in email marked as sent!");
          }}
          allowClose={checkinAdminTest}
          approachCompleteOverride={approachCompleteOverride}
        />
      </div>
    )}
    {showPacing && pacingInfo && (
      <PacingModal
        tier={pacingInfo.tier}
        daysBehind={pacingInfo.daysBehind}
        clipsCompleted={pacingInfo.clipsCompleted}
        totalClips={totalTopicDays}
        weekdaysElapsed={pacingInfo.weekdaysElapsed}
        missedClips={pacingInfo.missedClips}
        summitDay={pacingInfo.summitDay}
        isDayBeforeSummit={pacingInfo.dayBeforeSummit}
        isSummitDay={pacingInfo.summitDayIsToday}
        approachComplete={approachStatus?.complete}
        approachCatchUpItems={approachStatus?.catchUpItems}
        patchPills={patchProgress?.pills}
        patchBestCaseXp={patchProgress?.bestCaseXp}
        pacingLearners={pacingLearners}
        pacingLoading={pacingPerfLoading}
        currentViewerId={viewer!.id}
        onDismiss={() => {
          logModal("pacing", "dismissed", { tier: pacingInfo.tier });
          localStorage.setItem(`pacing_dismissed_${viewer!.id}`, new Date().toLocaleDateString());
          setShowPacing(false);
        }}
      />
    )}
    {/* Anchor Failure #1 — first time past Summit Day */}
    {showAnchorFailure && pacingInfo && (
      <AnchorFailureModal
        learnerName={viewer.name}
        managerName={progressData!.managerName ?? null}
        viewerId={viewer.id}
        startDate={pacingInfo.startDate}
        summitDay={pacingInfo.summitDay}
        adjustmentDay={pacingInfo.adjustmentDay}
        sessionsBehind={pacingInfo.incompleteSessions}
        missedClips={pacingInfo.missedClips}
        approachComplete={approachStatus?.complete}
        approachCatchUpItems={approachStatus?.catchUpItems}
        pacingLearners={pacingLearners}
        pacingLoading={pacingPerfLoading}
        currentViewerId={viewer.id}
        onDismiss={() => {
          localStorage.setItem(`anchor_failure_slack_sent_${viewer.id}`, "true");
          if (!localStorage.getItem(`anchor_adjustment_deadline_${viewer.id}`)) {
            localStorage.setItem(`anchor_adjustment_deadline_${viewer.id}`, pacingInfo.adjustmentDay.toISOString());
          }
          logModal("anchor_failure", "dismissed", { reason: "slack_sent" });
          setShowAnchorFailure(false);
        }}
      />
    )}
    {/* Anchor Failure #2 — escalated, missed Ascent Adjustment too */}
    {showAnchorEscalated && pacingInfo && (
      <AnchorFailureModal
        learnerName={viewer.name}
        managerName={progressData!.managerName ?? null}
        viewerId={viewer.id}
        startDate={pacingInfo.startDate}
        summitDay={pacingInfo.summitDay}
        adjustmentDay={(() => {
          const stored = localStorage.getItem(`anchor_adjustment_deadline_${viewer.id}`);
          return stored ? new Date(stored) : pacingInfo.adjustmentDay;
        })()}
        sessionsBehind={pacingInfo.incompleteSessions}
        missedClips={pacingInfo.missedClips}
        isEscalated
        approachComplete={approachStatus?.complete}
        approachCatchUpItems={approachStatus?.catchUpItems}
        pacingLearners={pacingLearners}
        pacingLoading={pacingPerfLoading}
        currentViewerId={viewer.id}
        onDismiss={() => {
          localStorage.setItem(`anchor_adjustment_slack_sent_${viewer.id}`, "true");
          logModal("anchor_escalated", "dismissed");
          setShowAnchorEscalated(false);
        }}
      />
    )}
    {/* Light Anchor — daily reminder */}
    {showLightAnchor && pacingInfo && (
      <LightAnchorModal
        summitDay={pacingInfo.summitDay}
        adjustmentDay={(() => {
          const stored = localStorage.getItem(`anchor_adjustment_deadline_${viewer.id}`);
          return stored ? new Date(stored) : pacingInfo.adjustmentDay;
        })()}
        adjustmentMissed={(() => {
          const stored = localStorage.getItem(`anchor_adjustment_deadline_${viewer.id}`);
          return stored ? isAfterDate(new Date(stored)) : false;
        })()}
        clipsCompleted={pacingInfo.clipsCompleted}
        totalClips={totalTopicDays}
        missedClips={pacingInfo.missedClips}
        approachComplete={approachStatus?.complete}
        approachCatchUpItems={approachStatus?.catchUpItems}
        pacingLearners={pacingLearners}
        pacingLoading={pacingPerfLoading}
        currentViewerId={viewer.id}
        onDismiss={() => { logModal("light_anchor", "dismissed"); setShowLightAnchor(false); }}
      />
    )}
    <div className="flex flex-col h-full overflow-hidden" style={{ backgroundColor: "#ECFDF5" }}>
      {/* Page header */}
      <div className="border-b border-green-900/20 px-6 py-4" style={{ backgroundColor: "#1B4332" }}>
        <div className="flex items-center justify-between max-w-4xl mx-auto w-full">
          <div className="flex items-center gap-2.5">
            <CampLogo size={44} className="shrink-0" />
            <div>
              <h1 className="text-xl font-bold text-white leading-tight">cAMP Ascent: Sales</h1>
              <p className="text-sm text-green-200 mt-0.5">🎞️ Watch. Engage. Ascend.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {[
              { path: "/xp", label: "XP-lanation", emoji: "🔭" },
              { path: "/leaderboard", label: "Leaderboard", emoji: "🏆" },
              { path: "/analytics", label: "Admin", emoji: "📊" },
            ].map((nav) => (
              <button
                key={nav.path}
                onClick={() => navigate(nav.path)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-green-200/30 bg-white/15 text-sm font-medium text-white hover:bg-white/25 transition-colors shadow-sm"
              >
                <span>{nav.emoji}</span>
                {nav.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="bg-[#2D6A4F]">
        <div className="flex max-w-4xl mx-auto w-full gap-2 px-3 py-2">
          <button
            onClick={() => setActiveTab("approach")}
            className={`flex-1 py-2.5 text-sm font-bold text-center rounded-lg transition-all ${
              activeTab === "approach"
                ? "bg-amber-500/90 text-white shadow-md shadow-amber-900/30"
                : "bg-white/10 text-green-200/70 hover:text-white hover:bg-white/15"
            }`}
          >
            🚡 The Approach
          </button>
          <button
            onClick={() => {
              summitInSightNavigatedRef.current = false; // Re-arm Summit in Sight if Approach still incomplete
              setActiveTab("ascent");
            }}
            className={`flex-1 py-2.5 text-sm font-bold text-center rounded-lg transition-all ${
              activeTab === "ascent"
                ? "bg-teal-500/90 text-white shadow-md shadow-teal-900/30"
                : "bg-white/10 text-green-200/70 hover:text-white hover:bg-white/15"
            }`}
          >
            🧗 The Ascent
          </button>
        </div>
      </div>

      {/* adminToolbar is rendered inside each tab container below */}

      {/* Tab Content */}
      {activeTab === "approach" ? (
        <div className="flex-1 overflow-auto">
          {/* Admin toolbar — Approach */}
          {viewer.isAdmin && (
            <div className="max-w-4xl mx-auto w-full px-6 pt-4">
              {viewer.isPathViewer ? pathViewerToolbar : adminToolbar}
            </div>
          )}
          {/* Hero banner — welcome only (no XP during Approach) */}
          <div className="max-w-4xl mx-auto w-full px-6 pt-6">
            <CampHeroBanner showXp={false} />
          </div>
          <Week1Page
            viewerId={viewer.id}
            viewerName={viewer.name}
            viewerRole={viewer.role}
            isAdmin={viewer.isAdmin}
            buildReactionSlot={buildReactionSlot}
            buildFeedbackSlot={buildFeedbackSlot}
            pacingLearners={pacingLearners}
            pacingLoading={pacingPerfLoading}
            sdrTestMode={sdrTestMode}
            onToggleSdrTest={handleToggleSdrTest}
            vpTestMode={vpTestMode}
            onToggleVpTest={handleToggleVpTest}
            onOpenRegistration={() => setPreviewMode("register")}
            onTestCheckin={(type, approachOverride) => {
              setCheckinType(type);
              setApproachCompleteOverride(approachOverride);
              setCheckinAdminTest(true);
              setShowCheckin(true);
            }}
            onBeginAscent={(unlockResult) => {
              setActiveTab("ascent");
              // Show First Achievement modal if they earned XP/badge
              if (unlockResult && !unlockResult.alreadyUnlocked) {
                setFirstAchievementData({
                  earnedXp: unlockResult.earnedXp ?? 0,
                  earnedBadge: unlockResult.earnedBadge ?? false,
                });
                setShowFirstAchievement(true);
              }
            }}
            onSwitchToAscent={() => {
              setActiveTab("ascent");
              // Day 8+ Oh Deer auto-unlock — trigger Approach check-in if not yet sent
              if (progressData && !progressData.approachCheckinSentAt && !week1Data?.isLegacyLearner) {
                setCheckinType("approach");
                setShowCheckin(true);
              }
            }}
          />
        </div>
      ) : (
      <div className="flex flex-col gap-4 p-6 max-w-4xl mx-auto w-full flex-1 overflow-auto">
        {/* Admin toolbar — Ascent */}
        {viewer.isAdmin && (viewer.isPathViewer ? pathViewerToolbar : adminToolbar)}

        {/* Hero banner — daily welcome + XP Progress Bar */}
        <CampHeroBanner showXp={!ascentTestMode} />

        {/* Welcome to the Trail — Weeks 2-4 manifesto */}
        <TrailManifesto viewerId={viewer.id} />

        {/* Before You Begin — collapsible */}
          <div className="rounded-xl border border-gray-200 shadow-sm overflow-hidden mb-2">
            <div className="px-5 py-3 bg-[#1B4332] rounded-t-xl">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                🎬 Before You Begin
              </h2>
              <p className="text-xs text-white/70 mt-0.5">
                How cAMP Ascent works — read before watching your first clip
              </p>
            </div>

            <div className="divide-y divide-gray-100 rounded-b-xl">
              <div className="flex items-start gap-3 px-5 py-3 bg-white">
                <span className="text-lg mt-0.5">🔇</span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Stay on the tab & keep your volume on</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Engagement is scored on two factors: tab focus (60%) and volume (40%). Switching tabs pauses the video and stops your timer. Muting won't pause it, but it drops your volume score — so keep it on.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-5 py-3 bg-white">
                <span className="text-lg mt-0.5">🪧</span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Answer Trail Markers as they appear</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Questions pop up during the video and pause playback. You need 80%+ engagement to unlock the next clip.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-5 py-3 bg-white">
                <span className="text-lg mt-0.5">🚁</span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Didn't pass? Search & Rescue kicks in</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Score below 80%? You'll get a second shot with a fresh set of questions. Pass S&R and you're through.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-5 py-3 bg-[#BBF7D0]">
                <span className="text-lg mt-0.5">⛈️</span>
                <div>
                  <p className="text-sm font-semibold text-emerald-900">Fail S&R? Weather the Storm adds 2 minutes</p>
                  <p className="text-xs text-emerald-800/80 mt-0.5">
                    You'll get a 2-minute study break with the session highlights before the next clip unlocks. Stay engaged and you'll rarely see this.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-5 py-3 bg-[#A7F3D0]">
                <span className="text-lg mt-0.5">🔭</span>
                <div>
                  <p className="text-sm font-semibold text-emerald-900">Check out the XP-lanation tab</p>
                  <p className="text-xs text-emerald-800/80 mt-0.5">
                    Everything you need to know about how XP works across clips. Earn points to maximize your Ascent and climb the leaderboard.
                  </p>
                </div>
              </div>
            </div>
          </div>

        {/* Clip list grouped by week */}
        <div className="flex flex-col gap-6">
          {weekGroups.map((week) =>
            week.clips.length > 0 ? (
              <section key={week.label}>
                <div
                  className={`flex flex-col items-center rounded-xl px-5 py-4 shadow-[0_1px_3px_rgba(0,0,0,0.08)] mb-4 text-center ${
                    week.allLocked ? "opacity-60" : ""
                  }`}
                  style={{ backgroundColor: "#1B4332" }}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{week.allLocked ? "🔒" : week.emoji}</span>
                    <h2 className="text-lg font-bold text-white">{week.label}</h2>
                    {!week.allLocked && week.completedCount > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/30 text-[10px] font-semibold text-emerald-200">
                        {week.completedCount}/{week.clips.length} done
                      </span>
                    )}
                  </div>
                  {week.title && (
                    <p className="text-sm font-semibold text-emerald-200 mt-1">{week.title}</p>
                  )}
                  {week.allLocked ? (
                    <p className="text-xs text-amber-300 mt-1">Complete the previous week to unlock</p>
                  ) : (
                    <>
                      {week.time && (
                        <p className="text-xs text-white mt-1">{week.time}</p>
                      )}
                      {week.note && (
                        <p className="text-[10px] text-gray-300 mt-1.5 max-w-xl leading-snug">{week.note}</p>
                      )}
                    </>
                  )}
                </div>

                {/* Hide clip list when entire week is locked */}
                {!week.allLocked && (
                <div className="flex flex-col gap-3">
                  {(() => {
                    const rendered = new Set<string>();
                    return week.clips.map((clip: any) => {
                      if (rendered.has(clip.id)) return null;

                      // Check if this clip is part of an A/B pair
                      const pair = AB_PAIRS.find(([a, b]) => clip.sortOrder === a);
                      if (pair) {
                        const clipB = week.clips.find((c: any) => c.sortOrder === pair[1]);
                        if (clipB) {
                          rendered.add(clip.id);
                          rendered.add(clipB.id);
                          const overallIdxA = clips.findIndex((c: any) => c.id === clip.id);
                          const prevClipA = overallIdxA > 0 ? clips[overallIdxA - 1] : undefined;
                          return (
                            <PairedClipCard
                              key={`pair-${clip.id}`}
                              clipA={clip}
                              clipB={clipB}
                              stateA={{
                                isLocked: !clip.unlocked,
                                isCompleted: clip.completed,
                                pausedElapsedSeconds: clip.pausedElapsedSeconds ?? 0,
                                xpEarned: clip.xpEarned ?? 0,
                              }}
                              stateB={{
                                isLocked: !clipB.unlocked,
                                isCompleted: clipB.completed,
                                pausedElapsedSeconds: clipB.pausedElapsedSeconds ?? 0,
                                xpEarned: clipB.xpEarned ?? 0,
                              }}
                              previousClipTitle={prevClipA ? prevClipA.title : undefined}
                              onWatchA={() => checkQuizAndNavigate(clip.dayLabel, () => navigate(`/watch/${clip.id}?source=library`))}
                              onWatchB={() => checkQuizAndNavigate(clipB.dayLabel, () => navigate(`/watch/${clipB.id}?source=library`))}
                              onReviewA={() => navigate(`/report/${clip.id}`)}
                              onReviewB={() => navigate(`/report/${clipB.id}`)}
                              onWheelAndDeal={handleWheelAndDeal}
                              onCampQuiz={handleCampQuiz}
                              wheelAndDealSortOrders={wheelAndDealSortOrders}
                              isLiteB={clipB.isLite === true}
                              underRenovationA={clip.underRenovation === true}
                              onZoomClipWatch={clip.sortOrder === 50 ? handleReachdeskWatch : undefined}
                              onZoomClipReview={clip.sortOrder === 50 ? () => navigate(`/report/reachdesk`) : undefined}
                              zoomClipWatched={clip.sortOrder === 50 ? reachdeskWatched : undefined}
                              reactionSlotA={buildReactionSlot(clip.id)}
                              reactionSlotB={buildReactionSlot(clipB.id)}
                              feedbackSlot={buildFeedbackSlot(`day_${clip.sortOrder}`)}
                            />
                          );
                        }
                      }

                      // Skip B clips that are already rendered in a pair
                      if (AB_PAIRS.some(([, b]) => clip.sortOrder === b)) {
                        return null;
                      }

                      // Standard single clip card
                      rendered.add(clip.id);
                      const overallIdx = clips.findIndex((c: any) => c.id === clip.id);
                      const prevClip = overallIdx > 0 ? clips[overallIdx - 1] : undefined;
                      return (
                        <ClipLibraryCard
                          key={clip.id}
                          clip={clip}
                          isLocked={!clip.unlocked}
                          isCompleted={clip.completed}
                          pausedElapsedSeconds={clip.pausedElapsedSeconds ?? 0}
                          xpEarned={clip.xpEarned ?? 0}
                          underRenovation={clip.underRenovation === true}
                          previousClipTitle={prevClip ? prevClip.title : undefined}
                          onWatch={() => checkQuizAndNavigate(clip.dayLabel, () => navigate(`/watch/${clip.id}?source=library`))}
                          onReview={() => navigate(`/report/${clip.id}`)}
                          onWheelAndDeal={handleWheelAndDeal}
                          onCampQuiz={handleCampQuiz}
                          wheelAndDealSortOrders={wheelAndDealSortOrders}
                          onViewGear={
                            clip.isTopicDay
                              ? () => checkQuizAndNavigate(clip.dayLabel, () => navigate(`/topic-gear/${clip.sortOrder === 60 ? "day5" : clip.sortOrder === 165 ? "day13_sdr_roe" : "day9"}/${clip.id}`))
                              : undefined
                          }
                          onZoomClipWatch={clip.sortOrder === 50 ? handleReachdeskWatch : undefined}
                          onZoomClipReview={clip.sortOrder === 50 ? () => navigate(`/report/reachdesk`) : undefined}
                          zoomClipWatched={clip.sortOrder === 50 ? reachdeskWatched : undefined}
                          onPodcasts={clip.sortOrder === 160 ? () => navigate("/podcasts") : undefined}
                          onBonusClip1Watch={clip.sortOrder === 180 ? handleBonusClip1Watch : undefined}
                          onBonusClip1Review={clip.sortOrder === 180 ? handleBonusClip1Review : undefined}
                          bonusClip1Watched={clip.sortOrder === 180 ? bonus1Watched : undefined}
                          onBonusClip2Watch={clip.sortOrder === 180 ? handleBonusClip2Watch : undefined}
                          onBonusClip2Review={clip.sortOrder === 180 ? handleBonusClip2Review : undefined}
                          bonusClip2Watched={clip.sortOrder === 180 ? bonus2Watched : undefined}
                          reactionSlot={buildReactionSlot(clip.id)}
                          feedbackSlot={buildFeedbackSlot(`day_${clip.sortOrder}`)}
                          extraContent={clip.sortOrder === 130 && isRealVP ? (
                            <p className="text-[11px] text-gray-400 text-center mt-1">
                              📋 Be sure to check your Ranger Report afterward for Velocity-specific services
                            </p>
                          ) : undefined}
                        />
                      );
                    });
                  })()}
                </div>
                )}
              </section>
            ) : null
          )}
        </div>

        {clips.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            <span className="text-4xl block mb-3">🌲</span>
            <p className="text-sm">No clips available yet. Check back soon!</p>
          </div>
        )}
      </div>
      )}
    </div>
    {/* Quiz Reminder Modal — hard gate */}
    {quizReminder && (
      <QuizReminderModal
        missingQuizDay={quizReminder.missingDay}
        onTakeQuiz={() => {
          handleCampQuiz(quizReminder.missingDay);
        }}
        onQuizClicked={() => {
          // Mark day as clicked locally so stale API data doesn't re-trigger
          setLocalQuizClicks((prev) => new Set(prev).add(quizReminder.missingDay));
          const action = quizReminder.pendingAction;
          setQuizReminder(null);
          action();
        }}
      />
    )}
    </>
  );
}
