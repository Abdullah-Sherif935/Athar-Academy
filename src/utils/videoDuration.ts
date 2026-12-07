import { loadYouTubeIframeApi } from './youtubeIframeApi';
import { parseYouTubeUrl } from './youtube';

export interface WeightedLessonItem {
  id: string;
  durationSeconds?: number | null;
  durationMinutes?: number | null;
}

export interface WeightedCourseProgress {
  completed: number;
  total: number;
  completedSeconds: number;
  totalSeconds: number;
  percent: number;
}

/**
 * Returns the exact duration of a lesson in seconds.
 * Falls back cleanly to `durationMinutes * 60` for legacy lessons created before `duration_seconds`.
 */
export function getLessonDurationSeconds(lesson: {
  durationSeconds?: number | null;
  durationMinutes?: number | null;
}): number {
  if (typeof lesson.durationSeconds === 'number' && Number.isFinite(lesson.durationSeconds) && lesson.durationSeconds > 0) {
    return Math.round(lesson.durationSeconds);
  }
  if (typeof lesson.durationMinutes === 'number' && Number.isFinite(lesson.durationMinutes) && lesson.durationMinutes > 0) {
    return Math.round(lesson.durationMinutes * 60);
  }
  return 0;
}

/**
 * Splits total seconds into total minutes (can exceed 59) + remaining seconds (0-59),
 * ideal for minutes + seconds form inputs.
 */
export function splitMinutesAndSeconds(totalSeconds: number): { minutes: number; seconds: number } {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}

/**
 * Formats seconds as digital clock notation: `MM:SS` (e.g. `20:35`, `05:08`) or `H:MM:SS` (`2:14:52`).
 */
export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats seconds as a concise localized human-readable label (e.g. `20 د 35 ث` / `20m 35s`).
 */
export function formatDurationLabel(totalSeconds: number, locale: 'ar' | 'en'): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe === 0) {
    return locale === 'ar' ? '0 ث' : '0s';
  }
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (locale === 'ar') {
    const parts: string[] = [];
    if (hrs > 0) parts.push(`${hrs} س`);
    if (mins > 0) parts.push(`${mins} د`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs} ث`);
    return parts.join(' ');
  }

  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

/**
 * Single source of truth for duration-weighted course completion percentage.
 * Mirrors PostgreSQL `public.rpc_calculate_course_progress(p_course_id)` exactly:
 * - Each published lesson contributes weight = `durationSeconds` (or `durationMinutes * 60`, min 60s).
 * - Completing a 20-min lesson in a 25-min course yields 80%; a 5-min lesson yields 20%.
 * - 0 completed => 0%, all completed => 100%, partial progress clamped to [1, 99].
 */
export function calculateWeightedCourseProgress(
  publishedLessons: WeightedLessonItem[],
  completedLessonIds: string[],
): WeightedCourseProgress {
  const total = publishedLessons.length;
  if (total === 0) {
    return { completed: 0, total: 0, completedSeconds: 0, totalSeconds: 0, percent: 0 };
  }

  const completedSet = new Set(completedLessonIds);
  let completed = 0;
  let totalWeight = 0;
  let completedWeight = 0;
  let totalSeconds = 0;
  let completedSeconds = 0;

  for (const lesson of publishedLessons) {
    const rawSec = getLessonDurationSeconds(lesson);
    const weight = rawSec > 0 ? rawSec : 60;
    totalWeight += weight;
    totalSeconds += rawSec;

    if (completedSet.has(lesson.id)) {
      completed += 1;
      completedWeight += weight;
      completedSeconds += rawSec;
    }
  }

  let percent = 0;
  if (completed >= total) {
    percent = 100;
  } else if (completed === 0) {
    percent = 0;
  } else if (totalWeight > 0) {
    percent = Math.min(99, Math.max(1, Math.round((completedWeight / totalWeight) * 100)));
  } else {
    percent = Math.round((completed / total) * 100);
  }

  return {
    completed,
    total,
    completedSeconds,
    totalSeconds,
    percent,
  };
}

/**
 * Calculates the approximate % weight a single lesson represents inside a course.
 */
export function getLessonWeightPercent(
  lesson: WeightedLessonItem,
  allPublishedLessons: WeightedLessonItem[],
): number {
  if (allPublishedLessons.length === 0) return 0;
  const totalWeight = allPublishedLessons.reduce((sum, item) => {
    const sec = getLessonDurationSeconds(item);
    return sum + (sec > 0 ? sec : 60);
  }, 0);
  if (totalWeight <= 0) return 0;
  const lessonSec = getLessonDurationSeconds(lesson);
  const weight = lessonSec > 0 ? lessonSec : 60;
  return Math.max(1, Math.round((weight / totalWeight) * 100));
}

/**
 * Probes exact video duration (in seconds) for a YouTube video ID using an off-screen
 * muted YouTube IFrame Player instance. Works for BOTH public and unlisted videos at $0 cost.
 */
async function probeYouTubeDuration(videoId: string, signal?: AbortSignal): Promise<number | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (signal?.aborted) return null;

  const YT = await loadYouTubeIframeApi();
  if (signal?.aborted) return null;

  return new Promise<number | null>((resolve) => {
    const hostEl = document.createElement('div');
    hostEl.setAttribute('aria-hidden', 'true');
    hostEl.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
    const playerMount = document.createElement('div');
    hostEl.appendChild(playerMount);
    document.body.appendChild(hostEl);

    let settled = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;
    let player: ReturnType<typeof createPlayer> | null = null;

    const cleanup = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      try {
        player?.destroy();
      } catch {
        // ignore teardown errors
      }
      player = null;
      hostEl.remove();
    };

    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };

    const onAbort = () => finish(null);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    timeoutTimer = window.setTimeout(() => finish(null), 10000);

    const createPlayer = () =>
      new YT.Player(playerMount, {
        host: 'https://www.youtube-nocookie.com',
        width: 1,
        height: 1,
        videoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          enablejsapi: 1,
          rel: 0,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            const readDuration = () => {
              try {
                const raw = event.target.getDuration();
                if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
                  finish(Math.round(raw));
                  return true;
                }
              } catch {
                // ignore
              }
              return false;
            };

            if (readDuration()) return;

            let attempts = 0;
            pollTimer = window.setInterval(() => {
              attempts += 1;
              if (readDuration() || attempts >= 16) {
                if (attempts >= 16) finish(null);
              }
            }, 250);
          },
          onError: () => {
            finish(null);
          },
        },
      });

    try {
      player = createPlayer();
    } catch {
      finish(null);
    }
  });
}

/**
 * Probes exact video duration for a Vimeo URL using Vimeo's public oEmbed JSON API.
 */
async function probeVimeoDuration(url: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`;
    const res = await fetch(endpoint, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { duration?: unknown };
    if (typeof data.duration === 'number' && Number.isFinite(data.duration) && data.duration > 0) {
      return Math.round(data.duration);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Probes exact video duration for a direct video URL (.mp4, .webm, .ogg) or local File
 * using an off-screen HTML5 <video preload="metadata"> element.
 */
async function probeHtmlVideoDuration(
  srcOrFile: string | File,
  signal?: AbortSignal,
): Promise<number | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (signal?.aborted) return null;

  return new Promise<number | null>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.crossOrigin = 'anonymous';
    const isFile = srcOrFile instanceof File;
    const objectUrl = isFile ? URL.createObjectURL(srcOrFile) : null;
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onAbort);
      video.removeAttribute('src');
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };

    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };

    const onAbort = () => finish(null);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const timeoutId = window.setTimeout(() => finish(null), 10000);

    video.onloadedmetadata = () => {
      const dur = video.duration;
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        finish(Math.round(dur));
      } else {
        finish(null);
      }
    };
    video.onerror = () => finish(null);
    video.src = objectUrl ?? (srcOrFile as string);
  });
}

/**
 * Automatically detects the exact video duration (in whole seconds) for any supported
 * video source: YouTube (public/unlisted), Vimeo, direct MP4/WebM URL, or local video File.
 */
export async function detectVideoDurationSeconds(params: {
  provider?: string;
  url?: string;
  videoId?: string;
  file?: File;
  signal?: AbortSignal;
}): Promise<number | null> {
  const { provider, url, videoId, file, signal } = params;

  if (file) {
    return probeHtmlVideoDuration(file, signal);
  }

  const trimmedUrl = (url ?? '').trim();
  const trimmedId = (videoId ?? '').trim();

  // 1. YouTube URL or 11-char YouTube Video ID
  const parsedYt = trimmedUrl ? parseYouTubeUrl(trimmedUrl) : null;
  if (parsedYt?.ok) {
    return probeYouTubeDuration(parsedYt.videoId, signal);
  }
  if (
    (!provider || provider === 'youtube' || provider === 'youtube_unlisted') &&
    /^[A-Za-z0-9_-]{11}$/.test(trimmedId)
  ) {
    return probeYouTubeDuration(trimmedId, signal);
  }

  // 2. Vimeo URL or numeric Vimeo ID
  if (provider === 'vimeo' || /vimeo\.com\/\d+/i.test(trimmedUrl)) {
    const vimeoUrl =
      trimmedUrl.startsWith('http')
        ? trimmedUrl
        : /^\d+$/.test(trimmedId)
          ? `https://vimeo.com/${trimmedId}`
          : '';
    if (vimeoUrl) {
      return probeVimeoDuration(vimeoUrl, signal);
    }
  }

  // 3. Direct HTML5 video URL
  const directUrl = trimmedUrl || (trimmedId.startsWith('http') ? trimmedId : '');
  if (directUrl && /^https?:\/\//i.test(directUrl)) {
    return probeHtmlVideoDuration(directUrl, signal);
  }

  return null;
}
