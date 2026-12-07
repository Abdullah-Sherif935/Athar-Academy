import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../../app/providers/AuthProvider';
import { useI18n } from '../../../../app/providers/I18nProvider';
import { Badge } from '../../../../components/ui';
import { getSignedResourceUrl } from '../../../../services/lmsService';
import {
  calculateWatchPercent,
  mergeWatchRanges,
  REQUIRED_VIDEO_WATCH_PERCENT,
  sumWatchRanges,
  type LessonWatchProgress,
  type WatchRange,
} from '../../../../utils/watchTracker';
import { useContentProtection } from '../../hooks/useContentProtection';
import { DynamicWatermark } from './DynamicWatermark';
import { extractYouTubeId } from './extractYouTubeId';
import { formatPlayerTime, PlayerControls } from './PlayerControls';
import type { PlayerPlaybackState, VideoPlayerAdapter, VideoProvider } from './types';
import { useYouTubeApi } from './useYouTubeApi';
import { createYouTubeAdapter } from './YouTubeAdapter';
import './lesson-player.css';

/**
 * Minimal vertical edge crop (%) applied symmetrically inside overflow:hidden
 * to clip any residual YouTube title bar on playback start while keeping
 * screen-recording lesson content visible (<= 6–8%).
 */
export const YOUTUBE_TOP_CROP_PERCENT = 6;

const PLAY_REVEAL_DELAY_MS = 300;
const PROGRESS_POLL_MS = 250;
const AUTO_SAVE_INTERVAL_MS = 10000;
const CONTROLS_IDLE_HIDE_MS = 2500;
const MIN_DELTA_AUTO_SAVE_SEC = 5;
const MIN_DELTA_EVENT_SAVE_SEC = 2;

export interface LessonPlayerProps {
  provider?: VideoProvider;
  videoRef?: string;
  posterUrl?: string | null;
  lessonTitle: string;
  courseCode?: string;
  courseId?: string;
  lessonId?: string;
  disableContentProtection?: boolean;
  initialSeconds?: number;
  expectedDurationSeconds?: number;
  initialWatchProgress?: LessonWatchProgress;
  hasNextLesson?: boolean;
  onNextLesson?: () => void;
  onSavePosition?: (seconds: number) => void;
  onPlaybackTimeChange?: (seconds: number) => void;
  onWatchProgressChange?: (progress: LessonWatchProgress) => void;
  onWatchProgressSave?: (progress: LessonWatchProgress, playbackSeconds: number) => void;
}

export function LessonPlayer({
  provider = 'youtube',
  videoRef,
  posterUrl,
  lessonTitle,
  courseCode,
  courseId,
  lessonId,
  disableContentProtection = false,
  initialSeconds = 0,
  expectedDurationSeconds,
  initialWatchProgress,
  hasNextLesson = false,
  onNextLesson,
  onSavePosition,
  onPlaybackTimeChange,
  onWatchProgressChange,
  onWatchProgressSave,
}: LessonPlayerProps) {
  const { user, profile, primaryRole } = useAuth();
  const { t, locale, dir } = useI18n();
  const isAr = locale === 'ar';
  const { ensureLoaded } = useYouTubeApi();
  const isProtectedStudent = Boolean(
    user && primaryRole === 'student' && !disableContentProtection,
  );
  const watermarkStudentName =
    (isAr ? profile?.full_name_ar : profile?.full_name_en) ||
    profile?.full_name_en ||
    profile?.full_name_ar ||
    user?.email ||
    '';
  const watermarkStudentEmail = profile?.email || user?.email || '';

  const youtubeId = provider === 'youtube' ? extractYouTubeId(videoRef) : null;
  const hasPlayableSource = provider === 'youtube' ? Boolean(youtubeId) : Boolean(videoRef?.trim());

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<VideoPlayerAdapter | null>(null);

  const initialSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const currentSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const lastSavedSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const restoredForRef = useRef<string | null>(null);
  const revealTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const onSaveRef = useRef(onSavePosition);
  const onTimeChangeRef = useRef(onPlaybackTimeChange);
  const onWatchChangeRef = useRef(onWatchProgressChange);
  const onWatchSaveRef = useRef(onWatchProgressSave);

  const watchedRangesRef = useRef<WatchRange[]>(initialWatchProgress?.watchedRanges ?? []);
  const watchedSecondsRef = useRef<number>(initialWatchProgress?.watchedSeconds ?? 0);
  const lastSavedWatchedRef = useRef<number>(initialWatchProgress?.watchedSeconds ?? 0);
  const lastPlayHeadRef = useRef<number | null>(null);
  const lastWallMsRef = useRef<number | null>(null);
  const playbackRateRef = useRef<number>(1);
  const durationRef = useRef<number>(0);
  const expectedDurRef = useRef<number>(expectedDurationSeconds ?? 0);
  const skipNoticeTimerRef = useRef<number | null>(null);
  const [skipNotice, setSkipNotice] = useState(false);

  useEffect(() => {
    onSaveRef.current = onSavePosition;
    onTimeChangeRef.current = onPlaybackTimeChange;
    onWatchChangeRef.current = onWatchProgressChange;
    onWatchSaveRef.current = onWatchProgressSave;
  }, [onPlaybackTimeChange, onSavePosition, onWatchProgressChange, onWatchProgressSave]);

  useEffect(() => {
    expectedDurRef.current = expectedDurationSeconds ?? 0;
  }, [expectedDurationSeconds]);

  // Resolved poster URL (supports direct https URL or private Supabase Storage path)
  const [resolvedPosterUrl, setResolvedPosterUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const raw = posterUrl?.trim();
    if (!raw) {
      setResolvedPosterUrl(null);
      return;
    }
    if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
      setResolvedPosterUrl(raw);
      return;
    }
    void getSignedResourceUrl(raw, 3600).then(({ url }) => {
      if (active) setResolvedPosterUrl(url ?? null);
    });
    return () => {
      active = false;
    };
  }, [posterUrl]);

  const [hasActivated, setHasActivated] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [playbackState, setPlaybackState] = useState<PlayerPlaybackState>('idle');
  const [isReady, setIsReady] = useState(false);
  const [coverVisible, setCoverVisible] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [currentTime, setCurrentTime] = useState<number>(Math.max(0, Math.floor(initialSeconds)));
  const [duration, setDuration] = useState<number>(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [availableRates, setAvailableRates] = useState<number[]>([0.5, 0.75, 1, 1.25, 1.5, 2]);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(
    initialSeconds > 0 ? formatPlayerTime(initialSeconds) : null,
  );

  const isPlaying = playbackState === 'playing';
  const isEnded = playbackState === 'ended';

  // Reset when lesson video source changes
  useEffect(() => {
    const nextSec = Math.max(0, Math.floor(initialSeconds));
    initialSecRef.current = nextSec;
    currentSecRef.current = nextSec;
    lastSavedSecRef.current = nextSec;
    restoredForRef.current = null;
    setHasActivated(false);
    setIsReady(false);
    setPlaybackState('idle');
    setCoverVisible(true);
    setControlsVisible(true);
    setErrorMsg(null);
    setDuration(0);
    durationRef.current = 0;
    setCurrentTime(nextSec);
    setLastSavedLabel(nextSec > 0 ? formatPlayerTime(nextSec) : null);
    const initCap = expectedDurRef.current > 0 ? expectedDurRef.current : undefined;
    const initRanges = mergeWatchRanges(initialWatchProgress?.watchedRanges ?? [], [], initCap);
    const initSec = initCap
      ? Math.min(initCap, Math.max(initialWatchProgress?.watchedSeconds ?? 0, sumWatchRanges(initRanges, initCap)))
      : Math.max(initialWatchProgress?.watchedSeconds ?? 0, sumWatchRanges(initRanges));
    watchedRangesRef.current = initRanges;
    watchedSecondsRef.current = initSec;
    lastSavedWatchedRef.current = initSec;
    lastPlayHeadRef.current = null;
    lastWallMsRef.current = null;
    setSkipNotice(false);
  }, [provider, videoRef]); // eslint-disable-line react-hooks/exhaustive-deps

  // Merge late-hydrated Supabase watch progress without overwriting newly watched seconds
  useEffect(() => {
    if (!initialWatchProgress) return;
    const cap = expectedDurRef.current > 0 ? expectedDurRef.current : undefined;
    const merged = mergeWatchRanges(watchedRangesRef.current, initialWatchProgress.watchedRanges, cap);
    const rawSec = Math.max(
      watchedSecondsRef.current,
      initialWatchProgress.watchedSeconds,
      sumWatchRanges(merged, cap),
    );
    const mergedSec = cap ? Math.min(cap, rawSec) : rawSec;
    watchedRangesRef.current = merged;
    watchedSecondsRef.current = mergedSec;
    lastSavedWatchedRef.current = Math.min(
      cap ?? Number.POSITIVE_INFINITY,
      Math.max(lastSavedWatchedRef.current, initialWatchProgress.watchedSeconds),
    );
  }, [initialWatchProgress]);

  // Late hydration of initialSeconds (e.g. Supabase progress resolves after mount)
  useEffect(() => {
    const nextSec = Math.max(0, Math.floor(initialSeconds));
    initialSecRef.current = nextSec;
    if (nextSec > 0) {
      setLastSavedLabel((prev) => prev ?? formatPlayerTime(nextSec));
      if (!hasActivated) {
        currentSecRef.current = nextSec;
        lastSavedSecRef.current = nextSec;
        setCurrentTime(nextSec);
      }
    }
  }, [hasActivated, initialSeconds]);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleControlsHide = useCallback(() => {
    clearIdleTimer();
    setControlsVisible(true);
    if (playbackState === 'playing') {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, CONTROLS_IDLE_HIDE_MS);
    }
  }, [clearIdleTimer, playbackState]);

  useEffect(() => {
    if (playbackState === 'playing') {
      scheduleControlsHide();
    } else {
      clearIdleTimer();
      setControlsVisible(true);
    }
    return clearIdleTimer;
  }, [clearIdleTimer, playbackState, scheduleControlsHide]);

  const triggerSkipNotice = useCallback(() => {
    setSkipNotice(true);
    if (skipNoticeTimerRef.current !== null) {
      window.clearTimeout(skipNoticeTimerRef.current);
    }
    skipNoticeTimerRef.current = window.setTimeout(() => {
      setSkipNotice(false);
      skipNoticeTimerRef.current = null;
    }, 3500);
  }, []);

  const flushWatchProgress = useCallback((force = false, explicitSec?: number) => {
    const durCap =
      expectedDurRef.current > 0
        ? expectedDurRef.current
        : Math.max(1, Math.round(durationRef.current));
    const watchedSec = Math.min(durCap, watchedSecondsRef.current);
    if (!force && watchedSec <= lastSavedWatchedRef.current) return;
    const pct = calculateWatchPercent(watchedSec, durCap);
    watchedSecondsRef.current = watchedSec;
    lastSavedWatchedRef.current = watchedSec;
    const playbackSec =
      explicitSec !== undefined ? Math.max(0, Math.floor(explicitSec)) : currentSecRef.current;
    onWatchSaveRef.current?.(
      {
        watchedSeconds: watchedSec,
        watchedRanges: watchedRangesRef.current,
        watchPercent: pct,
      },
      playbackSec,
    );
  }, []);

  const flushPosition = useCallback((minDelta: number, explicitSec?: number) => {
    const adapter = adapterRef.current;
    let sec = explicitSec;
    if (sec === undefined && adapter) {
      sec = Math.floor(adapter.getCurrentTime());
    }
    if (sec === undefined || !Number.isFinite(sec) || sec < 0) return;
    const rounded = Math.floor(sec);
    if (watchedSecondsRef.current > lastSavedWatchedRef.current) {
      flushWatchProgress(true, rounded);
      lastSavedSecRef.current = rounded;
      setLastSavedLabel(formatPlayerTime(rounded));
      return;
    }
    if (Math.abs(rounded - lastSavedSecRef.current) < minDelta) return;
    lastSavedSecRef.current = rounded;
    setLastSavedLabel(formatPlayerTime(rounded));
    onSaveRef.current?.(rounded);
  }, [flushWatchProgress]);

  useEffect(() => {
    return () => {
      if (skipNoticeTimerRef.current !== null) {
        window.clearTimeout(skipNoticeTimerRef.current);
      }
    };
  }, []);

  // Sync fullscreen state with our wrapper element
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Lazy-mount the provider adapter ONLY after the student clicks Play on the facade
  useEffect(() => {
    if (!hasActivated || !hasPlayableSource) return;

    if (provider !== 'youtube') {
      setErrorMsg(
        isAr
          ? 'مزوّد الفيديو المحدد سيُفعَّل قريبًا.'
          : 'This video provider adapter is not yet configured.',
      );
      setPlaybackState('error');
      setCoverVisible(true);
      return;
    }

    if (!youtubeId) return;

    let cancelled = false;
    setPlaybackState('loading');
    setIsReady(false);
    setErrorMsg(null);
    setCoverVisible(true);

    void ensureLoaded()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;

        const adapter = createYouTubeAdapter({
          YT,
          mountElement: mountRef.current,
          videoId: youtubeId,
          locale,
          startSeconds: initialSecRef.current,
        });
        adapterRef.current = adapter;

        const unsubReady = adapter.on('ready', ({ duration: dur, availableRates: rates, volume: vol, muted }) => {
          if (cancelled) return;
          setIsReady(true);
          if (dur > 0) {
            durationRef.current = dur;
            setDuration(dur);
          }
          if (rates.length > 0) setAvailableRates(rates);
          setVolume(vol);
          setIsMuted(muted);

          const resumeSec = initialSecRef.current;
          const safeResume = dur > 0 && resumeSec >= dur - 2 ? 0 : resumeSec;
          if (safeResume > 0 && restoredForRef.current !== youtubeId) {
            restoredForRef.current = youtubeId;
            adapter.seek(safeResume);
            currentSecRef.current = safeResume;
            setCurrentTime(safeResume);
          }
          adapter.play();
        });

        const unsubState = adapter.on('stateChange', ({ state }) => {
          if (cancelled) return;
          if (state === 'playing') {
            setPlaybackState('playing');
            const dur = adapter.getDuration();
            if (dur > 0) {
              durationRef.current = dur;
              setDuration(dur);
            }
            // Keep opaque cover until confirmed PLAYING + short delay so YouTube's
            // transient start/resume title bar never flashes into view.
            clearRevealTimer();
            revealTimerRef.current = window.setTimeout(() => {
              if (!cancelled) setCoverVisible(false);
            }, PLAY_REVEAL_DELAY_MS);
          } else if (state === 'ended') {
            clearRevealTimer();
            setCoverVisible(true);
            setPlaybackState('ended');
            const dur = Math.round(adapter.getDuration());
            if (dur > 0) {
              durationRef.current = dur;
              const effectiveTotal = Math.max(expectedDurRef.current, dur);
              if (
                lastPlayHeadRef.current !== null &&
                dur > lastPlayHeadRef.current &&
                dur - lastPlayHeadRef.current <= 3.5
              ) {
                const nextRanges = mergeWatchRanges(
                  watchedRangesRef.current,
                  [[lastPlayHeadRef.current, dur]],
                  effectiveTotal,
                );
                const nextWatched = Math.min(
                  effectiveTotal,
                  Math.max(
                    Math.min(effectiveTotal, watchedSecondsRef.current),
                    sumWatchRanges(nextRanges, effectiveTotal),
                  ),
                );
                const nextPct = calculateWatchPercent(nextWatched, effectiveTotal);
                watchedRangesRef.current = nextRanges;
                watchedSecondsRef.current = nextWatched;
                onWatchChangeRef.current?.({
                  watchedSeconds: nextWatched,
                  watchedRanges: nextRanges,
                  watchPercent: nextPct,
                });
              }
              flushWatchProgress(true, dur);
              lastSavedSecRef.current = dur;
              setLastSavedLabel(formatPlayerTime(dur));
            }
            // Immediately seek to 0 & pause to suppress YouTube's end-screen suggestions
            adapter.seek(0);
            adapter.pause();
            currentSecRef.current = 0;
            setCurrentTime(0);
          } else if (state === 'paused') {
            clearRevealTimer();
            setCoverVisible(true);
            setPlaybackState((prev) => (prev === 'ended' ? 'ended' : 'paused'));
            flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
          } else if (state === 'buffering') {
            setPlaybackState('buffering');
          }
        });

        const unsubRate = adapter.on('rateChange', ({ rate }) => {
          if (!cancelled) {
            playbackRateRef.current = rate;
            setPlaybackRate(rate);
          }
        });

        const unsubError = adapter.on('error', ({ message }) => {
          if (cancelled) return;
          clearRevealTimer();
          setCoverVisible(true);
          setIsReady(false);
          setPlaybackState('error');
          setErrorMsg(message);
        });

        // Clean up subscriptions on unmount/re-init
        const origDestroy = adapter.destroy;
        adapter.destroy = () => {
          unsubReady();
          unsubState();
          unsubRate();
          unsubError();
          origDestroy();
        };
      })
      .catch(() => {
        if (!cancelled) {
          setCoverVisible(true);
          setPlaybackState('error');
          setErrorMsg(
            isAr
              ? 'تعذر تحميل مشغل الفيديو. تحقق من الاتصال بالإنترنت وأعد المحاولة.'
              : 'Failed to load the video player. Please check your connection and retry.',
          );
        }
      });

    return () => {
      cancelled = true;
      clearRevealTimer();
      flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
      adapterRef.current?.destroy();
      adapterRef.current = null;
    };
  }, [clearRevealTimer, ensureLoaded, flushPosition, flushWatchProgress, hasActivated, hasPlayableSource, isAr, locale, provider, reloadNonce, youtubeId]);

  // Progress bar & anti-skip real watch interval tracking (250ms) ONLY while playing
  useEffect(() => {
    if (!isReady || !isPlaying) {
      lastPlayHeadRef.current = null;
      lastWallMsRef.current = null;
      return;
    }
    const id = window.setInterval(() => {
      const adapter = adapterRef.current;
      if (!adapter) return;
      const now = adapter.getCurrentTime();
      const dur = adapter.getDuration();
      const nowMs = Date.now();
      if (Number.isFinite(dur) && dur > 0) {
        durationRef.current = dur;
        setDuration(dur);
      }
      if (Number.isFinite(now) && now >= 0) {
        const floored = Math.floor(now);
        if (floored !== currentSecRef.current) {
          currentSecRef.current = floored;
          setCurrentTime(floored);
          onTimeChangeRef.current?.(floored);
        }

        const effectiveTotal = Math.max(
          expectedDurRef.current,
          Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0,
        );

        if (lastPlayHeadRef.current !== null && lastWallMsRef.current !== null && effectiveTotal > 0) {
          const wallDt = Math.max(0.1, (nowMs - lastWallMsRef.current) / 1000);
          const delta = now - lastPlayHeadRef.current;
          const maxAllowedDelta = Math.max(2.5, wallDt * Math.max(1, playbackRateRef.current) + 1.75);

          if (delta > 0 && delta <= maxAllowedDelta) {
            const nextRanges = mergeWatchRanges(
              watchedRangesRef.current,
              [[lastPlayHeadRef.current, now]],
              effectiveTotal,
            );
            const prevWatchedClamped = Math.min(effectiveTotal, watchedSecondsRef.current);
            const summed = sumWatchRanges(nextRanges, effectiveTotal);
            const nextWatched = Math.min(effectiveTotal, Math.max(prevWatchedClamped, summed));
            if (nextWatched !== watchedSecondsRef.current || nextRanges.length !== watchedRangesRef.current.length) {
              const prevPct = calculateWatchPercent(prevWatchedClamped, effectiveTotal);
              const nextPct = calculateWatchPercent(nextWatched, effectiveTotal);
              watchedRangesRef.current = nextRanges;
              watchedSecondsRef.current = nextWatched;
              const progressPayload: LessonWatchProgress = {
                watchedSeconds: nextWatched,
                watchedRanges: nextRanges,
                watchPercent: nextPct,
              };
              onWatchChangeRef.current?.(progressPayload);

              // Persist immediately upon crossing 90% threshold or every 5 new unique watched seconds
              const crossedUnlock =
                prevPct < REQUIRED_VIDEO_WATCH_PERCENT && nextPct >= REQUIRED_VIDEO_WATCH_PERCENT;
              if (crossedUnlock || nextWatched - lastSavedWatchedRef.current >= 5) {
                lastSavedWatchedRef.current = nextWatched;
                lastSavedSecRef.current = floored;
                setLastSavedLabel(formatPlayerTime(floored));
                onWatchSaveRef.current?.(progressPayload, floored);
              }
            }
          } else if (delta > maxAllowedDelta + 3) {
            triggerSkipNotice();
          }
        }

        lastPlayHeadRef.current = now;
        lastWallMsRef.current = nowMs;
      }
    }, PROGRESS_POLL_MS);
    return () => {
      window.clearInterval(id);
      lastPlayHeadRef.current = null;
      lastWallMsRef.current = null;
    };
  }, [isPlaying, isReady, triggerSkipNotice]);

  // Throttled Supabase resume save every 10s while playing
  useEffect(() => {
    if (!isReady || !isPlaying) return;
    const id = window.setInterval(() => {
      flushPosition(MIN_DELTA_AUTO_SAVE_SEC);
    }, AUTO_SAVE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [flushPosition, isPlaying, isReady]);

  // Save on tab hide & beforeunload
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
      }
    };
    const handleBeforeUnload = () => {
      flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [flushPosition]);

  // User actions
  const handleProtectionPause = useCallback(() => {
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;
    clearRevealTimer();
    setCoverVisible(true);
    setPlaybackState('paused');
    adapter.pause();
  }, [clearRevealTimer, isReady]);

  const { shieldVisible, shieldReason, dismissShield } = useContentProtection({
    enabled: isProtectedStudent && hasPlayableSource,
    containerRef: wrapperRef,
    isPlaying,
    onPausePlayback: handleProtectionPause,
    courseId,
    lessonId,
  });

  const handleActivateAndPlay = useCallback(() => {
    if (!hasActivated) {
      setHasActivated(true);
      setPlaybackState('loading');
      return;
    }
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;
    if (isEnded) {
      adapter.seek(0);
      currentSecRef.current = 0;
      setCurrentTime(0);
    }
    adapter.play();
  }, [hasActivated, isEnded, isReady]);

  const handleResumeFromShield = useCallback(() => {
    dismissShield();
    handleActivateAndPlay();
  }, [dismissShield, handleActivateAndPlay]);

  const handleTogglePlay = useCallback(() => {
    if (!hasActivated) {
      handleActivateAndPlay();
      return;
    }
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;

    if (isPlaying) {
      // Optimistic cover BEFORE pause takes effect so YouTube's paused overlay never flashes
      clearRevealTimer();
      setCoverVisible(true);
      setPlaybackState('paused');
      adapter.pause();
    } else {
      if (isEnded) {
        adapter.seek(0);
        currentSecRef.current = 0;
        setCurrentTime(0);
      }
      adapter.play();
    }
    scheduleControlsHide();
  }, [clearRevealTimer, handleActivateAndPlay, hasActivated, isEnded, isPlaying, isReady, scheduleControlsHide]);

  const handleSeekTo = useCallback(
    (nextSeconds: number) => {
      const adapter = adapterRef.current;
      if (!adapter || !isReady) return;
      const clamped = Math.max(0, duration > 0 ? Math.min(duration, nextSeconds) : nextSeconds);
      if (clamped > currentSecRef.current + 3) {
        triggerSkipNotice();
      }
      // Reset tracking cursor immediately so seeking never bridges skipped gaps
      lastPlayHeadRef.current = null;
      lastWallMsRef.current = null;
      adapter.seek(clamped);
      const rounded = Math.floor(clamped);
      currentSecRef.current = rounded;
      setCurrentTime(rounded);
      onTimeChangeRef.current?.(rounded);
      flushPosition(MIN_DELTA_EVENT_SAVE_SEC, rounded);
      scheduleControlsHide();
    },
    [duration, flushPosition, isReady, scheduleControlsHide, triggerSkipNotice],
  );

  const handleSeekDelta = useCallback(
    (delta: number) => {
      handleSeekTo(currentSecRef.current + delta);
    },
    [handleSeekTo],
  );

  const handleToggleMute = useCallback(() => {
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;
    if (isMuted || volume === 0) {
      adapter.unMute();
      setIsMuted(false);
      if (volume === 0) {
        adapter.setVolume(80);
        setVolume(80);
      }
    } else {
      adapter.mute();
      setIsMuted(true);
    }
    scheduleControlsHide();
  }, [isMuted, isReady, scheduleControlsHide, volume]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const adapter = adapterRef.current;
      if (!adapter || !isReady) return;
      const clamped = Math.max(0, Math.min(100, nextVol));
      adapter.setVolume(clamped);
      setVolume(clamped);
      if (clamped === 0) {
        adapter.mute();
        setIsMuted(true);
      } else if (isMuted) {
        adapter.unMute();
        setIsMuted(false);
      }
      scheduleControlsHide();
    },
    [isMuted, isReady, scheduleControlsHide],
  );

  const handleRateChange = useCallback(
    (rate: number) => {
      const adapter = adapterRef.current;
      if (!adapter || !isReady) return;
      if (!availableRates.includes(rate)) return;
      adapter.setRate(rate);
      setPlaybackRate(rate);
      scheduleControlsHide();
    },
    [availableRates, isReady, scheduleControlsHide],
  );

  const handleToggleCaptions = useCallback(() => {
    const adapter = adapterRef.current;
    if (!adapter || !isReady) return;
    setCaptionsEnabled((prev) => {
      const next = !prev;
      adapter.setCaptionsEnabled(next);
      return next;
    });
    scheduleControlsHide();
  }, [isReady, scheduleControlsHide]);

  const handleToggleFullscreen = useCallback(async () => {
    const el = wrapperRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen environments (e.g. iOS Safari inline)
    }
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  // Single-click = play/pause, double-click = fullscreen of our wrapper
  const handleShieldClick = () => {
    scheduleControlsHide();
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      void handleToggleFullscreen();
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      handleTogglePlay();
    }, 210);
  };

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  // Keyboard shortcuts on our wrapper (since YouTube disablekb=1)
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const tag = (event.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const key = event.key;
    if (key === ' ' || key.toLowerCase() === 'k') {
      event.preventDefault();
      handleTogglePlay();
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      handleSeekDelta(10);
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      handleSeekDelta(-10);
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      handleVolumeChange(volume + 10);
    } else if (key === 'ArrowDown') {
      event.preventDefault();
      handleVolumeChange(volume - 10);
    } else if (key.toLowerCase() === 'm') {
      event.preventDefault();
      handleToggleMute();
    } else if (key.toLowerCase() === 'c') {
      event.preventDefault();
      handleToggleCaptions();
    } else if (key.toLowerCase() === 'f') {
      event.preventDefault();
      void handleToggleFullscreen();
    }
  };

  // Fallback for non-video lessons (reading / practice without a video)
  if (!hasPlayableSource) {
    return (
      <div className="video-placeholder" role="region" aria-label={t('student.classroom.videoTitle')}>
        <Badge variant="teal">{t('student.classroom.videoBadge')}</Badge>
        <div className="video-placeholder__play" aria-hidden="true">
          <Play size={30} />
        </div>
        <div className="text-h3" style={{ color: 'var(--text-on-brand)' }}>
          {lessonTitle}
        </div>
        <p className="text-small" style={{ color: 'rgba(248, 250, 252, 0.8)', maxWidth: '52ch' }}>
          {t('student.classroom.videoSubtitle')}
        </p>
      </div>
    );
  }

  const NextArrow = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const cropStyle = {
    '--yt-crop-pct': `${YOUTUBE_TOP_CROP_PERCENT}%`,
  } as React.CSSProperties;

  return (
    <div className="athar-lp-outer">
      <div
        ref={wrapperRef}
        className="athar-lp"
        role="region"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onMouseMove={scheduleControlsHide}
        aria-label={
          isAr
            ? `مشغل أكاديمية أثر التعليمي: ${lessonTitle}`
            : `ATHAR ACADEMY Learning Player: ${lessonTitle}`
        }
      >
      {/* Branded Top Bar */}
      <div className="athar-lp__header">
        <div className="athar-lp__brand">
          <span className="athar-lp__brand-dot" aria-hidden="true" />
          <span className="athar-lp__brand-label">ATHAR PLAYER</span>
          <span className="athar-lp__title" title={lessonTitle}>
            {lessonTitle}
          </span>
        </div>
        <div className="athar-lp__header-meta">
          {courseCode ? (
            <span className="athar-lp__pill athar-lp__pill--code">
              <bdi className="ltr-inline">{courseCode}</bdi>
            </span>
          ) : null}
          {lastSavedLabel ? (
            <span className="athar-lp__pill">
              <BookmarkCheck size={13} aria-hidden="true" />
              <span>
                {isAr ? `محفوظ عند ${lastSavedLabel}` : `Saved at ${lastSavedLabel}`}
              </span>
            </span>
          ) : null}
        </div>
      </div>

      {/* 16:9 Stage with Facade, Non-Interactive Iframe, Click Shield & State-Driven Cover */}
      <div className="athar-lp__stage" style={cropStyle}>
        {/*
          Overlaying the YouTube player may conflict with YouTube's embedded-player policy;
          this is an accepted risk for the MVP, to be replaced by self-hosted HLS (see VideoProvider).
        */}
        {hasActivated ? (
          <div className="athar-lp__iframe-crop" aria-hidden="true">
            <div ref={mountRef} className="athar-lp__mount" />
          </div>
        ) : null}

        {/* Transparent Click-Capture Shield (blocks hover/clicks on iframe; single-click=play/pause, double-click=fullscreen) */}
        {hasActivated && !errorMsg && !isEnded ? (
          <div
            className="athar-lp__shield"
            onClick={handleShieldClick}
            role="presentation"
          />
        ) : null}

        {/* State-Driven Opaque Cover (Facade on initial load, dark cover on pause/buffer/ended) */}
        <div
          className={`athar-lp__cover${coverVisible ? ' athar-lp__cover--visible' : ''}`}
          aria-hidden={!coverVisible}
        >
          {resolvedPosterUrl ? (
            <img
              src={resolvedPosterUrl}
              alt=""
              className="athar-lp__poster-img"
              draggable={false}
            />
          ) : null}
          <div className="athar-lp__cover-scrim" />

          {/* Error State */}
          {errorMsg ? (
            <div className="athar-lp__cover-content" role="alert">
              <AlertTriangle size={32} style={{ color: '#fbbf24' }} aria-hidden="true" />
              <div className="athar-lp__cover-title">{errorMsg}</div>
              <button
                type="button"
                className="athar-lp__cta athar-lp__cta--primary"
                onClick={() => {
                  setErrorMsg(null);
                  setReloadNonce((n) => n + 1);
                }}
              >
                <RefreshCw size={16} aria-hidden="true" />
                <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
            </div>
          ) : playbackState === 'loading' || (playbackState === 'buffering' && !isReady) ? (
            /* Loading State */
            <div className="athar-lp__cover-content" role="status" aria-live="polite">
              <div className="athar-lp__spinner" aria-hidden="true" />
              <span className="athar-lp__cover-sub">
                {isAr ? 'جارٍ تجهيز فيديو الدرس...' : 'Preparing lesson video...'}
              </span>
            </div>
          ) : isEnded ? (
            /* Ended State: Replay / Next Lesson (no YouTube end screen) */
            <div className="athar-lp__cover-content">
              <span className="athar-lp__pill">
                {isAr ? 'انتهى الدرس' : 'Lesson Finished'}
              </span>
              <div className="athar-lp__cover-title">{lessonTitle}</div>
              <div className="athar-lp__ended-actions">
                <button
                  type="button"
                  className="athar-lp__cta athar-lp__cta--secondary"
                  onClick={handleTogglePlay}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>{isAr ? 'إعادة المشاهدة' : 'Replay'}</span>
                </button>
                {hasNextLesson && onNextLesson ? (
                  <button
                    type="button"
                    className="athar-lp__cta athar-lp__cta--primary"
                    onClick={onNextLesson}
                  >
                    <span>{isAr ? 'الدرس التالي' : 'Next Lesson'}</span>
                    <NextArrow size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            /* Initial Facade or Paused State */
            <div className="athar-lp__cover-content">
              <button
                type="button"
                className="athar-lp__big-play"
                onClick={handleTogglePlay}
                aria-label={
                  hasActivated
                    ? isAr
                      ? 'متابعة تشغيل الدرس'
                      : 'Resume lesson video'
                    : isAr
                      ? 'تشغيل فيديو الدرس'
                      : 'Play lesson video'
                }
              >
                <Play size={30} fill="currentColor" aria-hidden="true" />
              </button>
              <div className="athar-lp__cover-title">{lessonTitle}</div>
              <div className="athar-lp__cover-sub">
                {hasActivated
                  ? isAr
                    ? 'الفيديو متوقف مؤقتًا · اضغط للمتابعة'
                    : 'Paused · Click to resume'
                  : currentTime > 0
                    ? isAr
                      ? `متابعة من ${formatPlayerTime(currentTime)}`
                      : `Resume from ${formatPlayerTime(currentTime)}`
                    : isAr
                      ? 'اضغط لبدء مشاهدة الدرس'
                      : 'Click to start watching'}
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Student Watermark (stays visible in fullscreen, pointer-events: none) */}
        <DynamicWatermark
          enabled={isProtectedStudent}
          studentName={watermarkStudentName}
          studentEmail={watermarkStudentEmail}
          userId={user?.id ?? ''}
          isFullscreen={isFullscreen}
        />

        {/* Privacy Shield Overlay (inside fullscreen container) */}
        {shieldVisible ? (
          <div className="athar-lp__privacy-shield" role="alert" aria-live="assertive">
            <div className="athar-lp__privacy-card">
              <div className="athar-lp__privacy-icon" aria-hidden="true">
                <Lock size={24} />
              </div>
              {shieldReason === 'screenshot' ? (
                <div className="athar-lp__privacy-title">
                  {t('student.classroom.protectionScreenshotNotice')}
                </div>
              ) : (
                <>
                  <div className="athar-lp__privacy-title">
                    {t('student.classroom.protectionTabHiddenTitle')}
                  </div>
                  <p className="athar-lp__privacy-sub">
                    {t('student.classroom.protectionTabHiddenBody')}
                  </p>
                  <button
                    type="button"
                    className="athar-lp__cta athar-lp__cta--primary"
                    onClick={handleResumeFromShield}
                  >
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    <span>{t('student.classroom.protectionResumeBtn')}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Branded Custom Controls Bar */}
      <PlayerControls
        isAr={isAr}
        isReady={isReady}
        isPlaying={isPlaying}
        visible={controlsVisible || !isPlaying}
        currentTime={currentTime}
        duration={duration}
        isMuted={isMuted}
        volume={volume}
        playbackRate={playbackRate}
        availableRates={availableRates}
        captionsEnabled={captionsEnabled}
        isFullscreen={isFullscreen}
        onTogglePlay={handleTogglePlay}
        onSeekTo={handleSeekTo}
        onSeekDelta={handleSeekDelta}
        onToggleMute={handleToggleMute}
        onVolumeChange={handleVolumeChange}
        onRateChange={handleRateChange}
        onToggleCaptions={handleToggleCaptions}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onInteract={scheduleControlsHide}
      />

      {skipNotice ? (
        <div
          role="status"
          className="text-caption"
          style={{
            padding: '8px 14px',
            background: 'rgba(249, 115, 22, 0.14)',
            color: 'var(--brand-orange)',
            borderTop: '1px solid rgba(249, 115, 22, 0.25)',
            fontWeight: 600,
            textAlign: 'center',
          }}
        >
          {isAr
            ? `تنبيه: التقديم السريع لا يُحتسب ضمن نسبة المشاهدة المطلوبة (${REQUIRED_VIDEO_WATCH_PERCENT}%) لإتمام الدرس.`
            : `Note: Skipping ahead does not count toward the required ${REQUIRED_VIDEO_WATCH_PERCENT}% watch verification.`}
        </div>
      ) : null}
      </div>

      {isProtectedStudent ? (
        <div className="athar-lp__protection-notice">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>{t('student.classroom.protectionNotice')}</span>
        </div>
      ) : null}
    </div>
  );
}
