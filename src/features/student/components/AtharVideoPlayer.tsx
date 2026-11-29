import {
  AlertTriangle,
  BookmarkCheck,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Badge } from '../../../components/ui';
import { isValidYouTubeVideoId } from '../../../utils/youtube';
import {
  loadYouTubeIframeApi,
  YT_PLAYER_STATE,
  type YTPlayerInstance,
} from '../../../utils/youtubeIframeApi';
import './athar-video-player.css';

export interface AtharVideoPlayerProps {
  videoId?: string;
  lessonTitle: string;
  courseCode?: string;
  initialSeconds?: number;
  onSavePosition?: (seconds: number) => void;
  onPlaybackTimeChange?: (seconds: number) => void;
}

function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function getYouTubeErrorMessage(code: number, isAr: boolean): string {
  switch (code) {
    case 2:
      return isAr
        ? 'معرّف الفيديو غير صالح. يرجى إبلاغ المدرب.'
        : 'Invalid YouTube video ID. Please notify the instructor.';
    case 5:
      return isAr
        ? 'تعذر تشغيل الفيديو في مشغل HTML5 على هذا المتصفح.'
        : 'HTML5 video playback error in this browser.';
    case 100:
      return isAr
        ? 'الفيديو غير متاح أو تم حذفه أو تعيينه كخاص على YouTube.'
        : 'This video is unavailable, removed, or set to private on YouTube.';
    case 101:
    case 150:
      return isAr
        ? 'مالك الفيديو قام بتعطيل التضمين خارج YouTube.'
        : 'Embedding has been disabled by the video owner on YouTube.';
    default:
      return isAr
        ? 'حدث خطأ أثناء تحميل الفيديو من YouTube. تحقق من الاتصال وأعد المحاولة.'
        : 'Unable to load the video from YouTube. Check your connection and retry.';
  }
}

const AUTO_SAVE_INTERVAL_MS = 15000;
const MIN_DELTA_AUTO_SAVE_SEC = 5;
const MIN_DELTA_EVENT_SAVE_SEC = 2;

export function AtharVideoPlayer({
  videoId,
  lessonTitle,
  courseCode,
  initialSeconds = 0,
  onSavePosition,
  onPlaybackTimeChange,
}: AtharVideoPlayerProps) {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const validId = isValidYouTubeVideoId(videoId) ? videoId!.trim() : null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const lastSavedSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const currentSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const onSaveRef = useRef(onSavePosition);
  const onTimeChangeRef = useRef(onPlaybackTimeChange);
  const initialSecRef = useRef<number>(Math.max(0, Math.floor(initialSeconds)));
  const restoredForVideoRef = useRef<string | null>(null);

  useEffect(() => {
    onSaveRef.current = onSavePosition;
    onTimeChangeRef.current = onPlaybackTimeChange;
  }, [onPlaybackTimeChange, onSavePosition]);

  useEffect(() => {
    const nextSec = Math.max(0, Math.floor(initialSeconds));
    initialSecRef.current = nextSec;
    if (nextSec > 0) {
      setLastSavedLabel((prev) => prev ?? formatTime(nextSec));
    }
  }, [initialSeconds]);

  const [reloadNonce, setReloadNonce] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(Math.max(0, Math.floor(initialSeconds)));
  const [duration, setDuration] = useState<number>(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [availableRates, setAvailableRates] = useState<number[]>([0.5, 0.75, 1, 1.25, 1.5, 2]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(
    initialSeconds > 0 ? formatTime(initialSeconds) : null,
  );

  const speedSelectId = useId();

  const flushPosition = useCallback((minDelta: number, explicitSec?: number) => {
    const player = playerRef.current;
    let sec = explicitSec;
    if (sec === undefined && player) {
      try {
        sec = Math.floor(player.getCurrentTime());
      } catch {
        sec = currentSecRef.current;
      }
    }
    if (sec === undefined || !Number.isFinite(sec) || sec < 0) return;
    const rounded = Math.floor(sec);
    if (Math.abs(rounded - lastSavedSecRef.current) < minDelta) return;
    lastSavedSecRef.current = rounded;
    setLastSavedLabel(formatTime(rounded));
    onSaveRef.current?.(rounded);
  }, []);

  // Sync fullscreen state
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Initialize Official YouTube IFrame Player API
  useEffect(() => {
    if (!validId) return;

    let cancelled = false;
    setIsReady(false);
    setIsPlaying(false);
    setErrorMsg(null);
    setDuration(0);
    restoredForVideoRef.current = null;
    lastSavedSecRef.current = initialSecRef.current;
    currentSecRef.current = initialSecRef.current;
    setCurrentTime(initialSecRef.current);
    setLastSavedLabel(initialSecRef.current > 0 ? formatTime(initialSecRef.current) : null);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;

        // Clean mount container before constructing new YT.Player
        mountRef.current.innerHTML = '';
        const targetDiv = document.createElement('div');
        mountRef.current.appendChild(targetDiv);

        const startSec = initialSecRef.current;
        const player = new YT.Player(targetDiv, {
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          videoId: validId,
          playerVars: {
            autoplay: 0,
            controls: 1, // Retain native YouTube controls & branding
            enablejsapi: 1,
            fs: 1,
            hl: locale,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
            ...(startSec > 0 ? { start: startSec } : {}),
          },
          events: {
            onReady: ({ target }) => {
              if (cancelled) return;
              playerRef.current = target;
              setIsReady(true);
              try {
                const dur = target.getDuration();
                if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                const rates = target.getAvailablePlaybackRates();
                if (Array.isArray(rates) && rates.length > 0) setAvailableRates(rates);
                setPlaybackRate(target.getPlaybackRate() || 1);
                setIsMuted(target.isMuted());
                setVolume(target.getVolume());
                if (startSec > 0 && restoredForVideoRef.current !== validId) {
                  restoredForVideoRef.current = validId;
                  setCurrentTime(startSec);
                }
              } catch {
                // ignore optional getter errors
              }
            },
            onStateChange: ({ target, data }) => {
              if (cancelled) return;
              if (data === YT_PLAYER_STATE.PLAYING) {
                setIsPlaying(true);
                try {
                  const dur = target.getDuration();
                  if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                } catch {
                  // ignore
                }
              } else if (data === YT_PLAYER_STATE.PAUSED) {
                setIsPlaying(false);
                flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
              } else if (data === YT_PLAYER_STATE.ENDED) {
                setIsPlaying(false);
                try {
                  const dur = Math.floor(target.getDuration());
                  if (dur > 0) {
                    setCurrentTime(dur);
                    currentSecRef.current = dur;
                    flushPosition(1, dur);
                  }
                } catch {
                  flushPosition(1);
                }
              }
            },
            onPlaybackRateChange: ({ data }) => {
              if (!cancelled && Number.isFinite(data)) {
                setPlaybackRate(data);
              }
            },
            onError: ({ data }) => {
              if (cancelled) return;
              setIsPlaying(false);
              setIsReady(false);
              setErrorMsg(getYouTubeErrorMessage(data, locale === 'ar'));
            },
          },
        });

        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg(
            locale === 'ar'
              ? 'تعذر تحميل واجهة مشغل YouTube. تحقق من الاتصال بالإنترنت وأعد المحاولة.'
              : 'Failed to load YouTube Player API. Please check your connection and retry.',
          );
        }
      });

    return () => {
      cancelled = true;
      flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore destroy errors on rapid unmount
        }
        playerRef.current = null;
      }
    };
  }, [flushPosition, locale, reloadNonce, validId]);

  // Late-hydrated initialSeconds restore (e.g. if Supabase snapshot resolves right after player ready)
  useEffect(() => {
    const targetSec = Math.max(0, Math.floor(initialSeconds));
    if (!isReady || !validId || targetSec <= 0) return;
    if (restoredForVideoRef.current === validId) return;
    restoredForVideoRef.current = validId;
    try {
      playerRef.current?.seekTo(targetSec, true);
      setCurrentTime(targetSec);
      currentSecRef.current = targetSec;
      lastSavedSecRef.current = targetSec;
      setLastSavedLabel(formatTime(targetSec));
    } catch {
      // ignore
    }
  }, [initialSeconds, isReady, validId]);

  // Smooth UI time polling (1s) while playing
  useEffect(() => {
    if (!isReady || !isPlaying) return;
    const id = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      try {
        const now = Math.floor(player.getCurrentTime());
        const dur = player.getDuration();
        if (Number.isFinite(now) && now >= 0) {
          currentSecRef.current = now;
          setCurrentTime(now);
          onTimeChangeRef.current?.(now);
        }
        if (Number.isFinite(dur) && dur > 0) {
          setDuration(dur);
        }
      } catch {
        // ignore
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, isReady]);

  // Throttled DB auto-save every 15s while playing (avoids excessive writes)
  useEffect(() => {
    if (!isReady || !isPlaying) return;
    const id = window.setInterval(() => {
      flushPosition(MIN_DELTA_AUTO_SAVE_SEC);
    }, AUTO_SAVE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [flushPosition, isPlaying, isReady]);

  // Save when user switches tabs or leaves page
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPosition(MIN_DELTA_EVENT_SAVE_SEC);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [flushPosition]);

  // Controls handlers
  const handleTogglePlay = useCallback(() => {
    const player = playerRef.current;
    if (!player || !isReady) return;
    try {
      if (isPlaying) {
        player.pauseVideo();
      } else {
        player.playVideo();
      }
    } catch {
      // ignore
    }
  }, [isPlaying, isReady]);

  const handleSeekTo = useCallback(
    (nextSeconds: number) => {
      const player = playerRef.current;
      if (!player || !isReady) return;
      const clamped = Math.max(0, duration > 0 ? Math.min(duration, nextSeconds) : nextSeconds);
      try {
        player.seekTo(clamped, true);
        const rounded = Math.floor(clamped);
        currentSecRef.current = rounded;
        setCurrentTime(rounded);
        onTimeChangeRef.current?.(rounded);
        flushPosition(MIN_DELTA_EVENT_SAVE_SEC, rounded);
      } catch {
        // ignore
      }
    },
    [duration, flushPosition, isReady],
  );

  const handleToggleMute = useCallback(() => {
    const player = playerRef.current;
    if (!player || !isReady) return;
    try {
      if (isMuted) {
        player.unMute();
        setIsMuted(false);
        if (volume === 0) {
          player.setVolume(80);
          setVolume(80);
        }
      } else {
        player.mute();
        setIsMuted(true);
      }
    } catch {
      // ignore
    }
  }, [isMuted, isReady, volume]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const player = playerRef.current;
      if (!player || !isReady) return;
      const clamped = Math.max(0, Math.min(100, nextVol));
      try {
        player.setVolume(clamped);
        setVolume(clamped);
        if (clamped === 0) {
          player.mute();
          setIsMuted(true);
        } else if (isMuted) {
          player.unMute();
          setIsMuted(false);
        }
      } catch {
        // ignore
      }
    },
    [isMuted, isReady],
  );

  const handleSpeedChange = useCallback(
    (rate: number) => {
      const player = playerRef.current;
      if (!player || !isReady) return;
      try {
        player.setPlaybackRate(rate);
        setPlaybackRate(rate);
      } catch {
        // ignore
      }
    },
    [isReady],
  );

  const handleToggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen environments
    }
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const targetTag = (event.target as HTMLElement)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      return;
    }
    if (event.key === ' ' || event.key.toLowerCase() === 'k') {
      event.preventDefault();
      handleTogglePlay();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      handleSeekTo(currentSecRef.current + 10);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      handleSeekTo(currentSecRef.current - 10);
    } else if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      handleToggleMute();
    } else if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      void handleToggleFullscreen();
    }
  };

  // Fallback for non-video lessons (reading / practice without video)
  if (!validId) {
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

  return (
    <div
      ref={containerRef}
      className="athar-player"
      role="region"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={
        isAr
          ? `مشغل أكاديمية أثر التعليمي: ${lessonTitle}`
          : `ATHAR ACADEMY Learning Player: ${lessonTitle}`
      }
    >
      {/* Branded Top Bar (above iframe — never covers YouTube player UI) */}
      <div className="athar-player__header">
        <div className="athar-player__brand">
          <span className="athar-player__brand-dot" aria-hidden="true" />
          <span className="athar-player__brand-label">ATHAR PLAYER</span>
          <span className="athar-player__title" title={lessonTitle}>
            {lessonTitle}
          </span>
        </div>
        <div className="athar-player__header-meta">
          {courseCode ? (
            <span className="athar-player__pill athar-player__pill--code">
              <bdi className="ltr-inline">{courseCode}</bdi>
            </span>
          ) : null}
          {lastSavedLabel ? (
            <span className="athar-player__pill">
              <BookmarkCheck size={13} aria-hidden="true" />
              <span>
                {isAr ? `محفوظ عند ${lastSavedLabel}` : `Saved at ${lastSavedLabel}`}
              </span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Unobstructed 16:9 Official YouTube IFrame Player Stage */}
      <div className="athar-player__stage">
        <div ref={mountRef} className="athar-player__mount" />

        {!isReady && !errorMsg ? (
          <div className="athar-player__state" role="status" aria-live="polite">
            <div className="athar-player__spinner" aria-hidden="true" />
            <span className="text-small">
              {isAr ? 'جارٍ تحميل مشغل الدرس...' : 'Loading lesson video...'}
            </span>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="athar-player__state" role="alert">
            <AlertTriangle size={28} style={{ color: '#fbbf24' }} aria-hidden="true" />
            <div className="text-small" style={{ maxWidth: '46ch' }}>
              {errorMsg}
            </div>
            <button
              type="button"
              className="athar-player__btn athar-player__btn--primary"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Branded Learning Controls Bar (below iframe — official API controls only) */}
      <div className="athar-player__controls">
        <div className="athar-player__timeline">
          <span className="athar-player__time">{formatTime(currentTime)}</span>
          <input
            type="range"
            className="athar-player__scrubber"
            min={0}
            max={Math.max(duration, currentTime, 1)}
            step={1}
            value={currentTime}
            disabled={!isReady || duration <= 0}
            aria-label={isAr ? 'شريط التقديم والترجيع' : 'Seek playback timeline'}
            onChange={(e) => handleSeekTo(Number(e.target.value))}
          />
          <span className="athar-player__time">{duration > 0 ? formatTime(duration) : '--:--'}</span>
        </div>

        <div className="athar-player__bar">
          <div className="athar-player__group">
            <button
              type="button"
              className="athar-player__btn athar-player__btn--primary"
              disabled={!isReady}
              onClick={handleTogglePlay}
              aria-label={
                isPlaying
                  ? isAr
                    ? 'إيقاف مؤقت'
                    : 'Pause'
                  : isAr
                    ? 'تشغيل'
                    : 'Play'
              }
            >
              {isPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
            </button>

            <button
              type="button"
              className="athar-player__btn"
              disabled={!isReady}
              onClick={() => handleSeekTo(currentSecRef.current - 10)}
              aria-label={isAr ? 'رجوع 10 ثوانٍ' : 'Rewind 10 seconds'}
              title={isAr ? 'رجوع 10 ثوانٍ' : 'Rewind 10s'}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span className="ltr-inline">-10s</span>
            </button>

            <button
              type="button"
              className="athar-player__btn"
              disabled={!isReady}
              onClick={() => handleSeekTo(currentSecRef.current + 10)}
              aria-label={isAr ? 'تقديم 10 ثوانٍ' : 'Forward 10 seconds'}
              title={isAr ? 'تقديم 10 ثوانٍ' : 'Forward 10s'}
            >
              <RotateCw size={14} aria-hidden="true" />
              <span className="ltr-inline">+10s</span>
            </button>
          </div>

          <div className="athar-player__group">
            <button
              type="button"
              className="athar-player__btn"
              disabled={!isReady}
              onClick={handleToggleMute}
              aria-label={
                isMuted
                  ? isAr
                    ? 'إلغاء كتم الصوت'
                    : 'Unmute'
                  : isAr
                    ? 'كتم الصوت'
                    : 'Mute'
              }
            >
              {isMuted || volume === 0 ? (
                <VolumeX size={15} aria-hidden="true" />
              ) : (
                <Volume2 size={15} aria-hidden="true" />
              )}
            </button>

            <input
              type="range"
              className="athar-player__volume-slider"
              min={0}
              max={100}
              step={5}
              value={isMuted ? 0 : volume}
              disabled={!isReady}
              aria-label={isAr ? 'مستوى الصوت' : 'Volume'}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
            />

            <label htmlFor={speedSelectId} className="sr-only">
              {isAr ? 'سرعة التشغيل' : 'Playback speed'}
            </label>
            <select
              id={speedSelectId}
              className="athar-player__speed"
              value={playbackRate}
              disabled={!isReady}
              aria-label={isAr ? 'سرعة التشغيل' : 'Playback speed'}
              onChange={(e) => handleSpeedChange(Number(e.target.value))}
            >
              {availableRates.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}x
                </option>
              ))}
            </select>

            <button
              type="button"
              className="athar-player__btn"
              disabled={!isReady}
              onClick={() => void handleToggleFullscreen()}
              aria-label={
                isFullscreen
                  ? isAr
                    ? 'الخروج من ملء الشاشة'
                    : 'Exit fullscreen'
                  : isAr
                    ? 'ملء الشاشة'
                    : 'Fullscreen'
              }
            >
              {isFullscreen ? (
                <Minimize2 size={15} aria-hidden="true" />
              ) : (
                <Maximize2 size={15} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="athar-player__footer-note">
          <span>
            {isAr
              ? 'مشغل أكاديمية أثر التعليمي · مدعوم بواجهة YouTube IFrame الرسمية (يتم حفظ موضع المشاهدة تلقائيًا)'
              : 'ATHAR ACADEMY Learning Player · Powered by official YouTube IFrame API (position auto-saved)'}
          </span>
          <a
            href={`https://www.youtube.com/watch?v=${validId}`}
            target="_blank"
            rel="noreferrer"
            className="athar-player__yt-link"
          >
            <ExternalLink size={12} aria-hidden="true" />
            <span>YouTube</span>
          </a>
        </div>
      </div>
    </div>
  );
}
