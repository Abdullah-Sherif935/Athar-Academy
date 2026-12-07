export type WatchRange = [number, number];

export interface LessonWatchProgress {
  watchedSeconds: number;
  watchedRanges: WatchRange[];
  watchPercent: number;
}

export const REQUIRED_VIDEO_WATCH_PERCENT = 90;

/**
 * Normalizes and merges overlapping or adjacent `[start, end]` integer intervals.
 * Rewatching already-watched segments never double-counts seconds.
 */
export function mergeWatchRanges(
  existing: WatchRange[],
  incoming: WatchRange[],
  maxSeconds?: number,
): WatchRange[] {
  const cap = typeof maxSeconds === 'number' && Number.isFinite(maxSeconds) && maxSeconds > 0
    ? Math.ceil(maxSeconds)
    : Number.POSITIVE_INFINITY;

  const normalized: WatchRange[] = [];
  const all = [...existing, ...incoming];

  for (const item of all) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const rawS = Number(item[0]);
    const rawE = Number(item[1]);
    if (!Number.isFinite(rawS) || !Number.isFinite(rawE)) continue;
    const s = Math.max(0, Math.min(cap, Math.floor(rawS)));
    const e = Math.max(0, Math.min(cap, Math.ceil(rawE)));
    if (e > s) {
      normalized.push([s, e]);
    }
  }

  if (normalized.length === 0) return [];
  normalized.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: WatchRange[] = [normalized[0]];
  for (let i = 1; i < normalized.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = normalized[i];
    if (curr[0] <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push([curr[0], curr[1]]);
    }
  }

  return merged;
}

/**
 * Returns total unique watched seconds from merged intervals.
 */
export function sumWatchRanges(ranges: WatchRange[], maxSeconds?: number): number {
  const merged = mergeWatchRanges(ranges, [], maxSeconds);
  const sum = merged.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0);
  if (typeof maxSeconds === 'number' && Number.isFinite(maxSeconds) && maxSeconds > 0) {
    return Math.min(Math.round(maxSeconds), sum);
  }
  return sum;
}

/**
 * Computes exact watch percentage (0-100) matching PostgreSQL `rpc_upsert_lesson_progress`.
 */
export function calculateWatchPercent(watchedSeconds: number, totalSeconds: number): number {
  const safeTotal = Math.max(1, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const safeWatched = Math.max(0, Math.min(safeTotal, Math.round(watchedSeconds)));
  return Math.min(100, Math.max(0, Math.round((safeWatched / safeTotal) * 100)));
}

/**
 * Determines whether a lesson requires >= 90% video watch verification before completion.
 * Reading lessons or lessons without a playable video (or with admin-hidden video) are exempt.
 */
export function lessonRequiresVideoWatch(lesson: {
  lessonType?: string;
  isVideoHiddenByAdmin?: boolean;
  videoRef?: string;
  videoSourceId?: string;
  videoUrl?: string;
}): boolean {
  if (lesson.lessonType === 'reading') return false;
  if (lesson.isVideoHiddenByAdmin) return false;
  const hasVideo = Boolean(
    lesson.videoRef?.trim() || lesson.videoSourceId?.trim() || lesson.videoUrl?.trim(),
  );
  return hasVideo;
}

/**
 * Parses raw `watched_ranges` JSON from Supabase safely into `WatchRange[]`.
 */
export function parseWatchRangesFromDb(raw: unknown): WatchRange[] {
  if (!Array.isArray(raw)) return [];
  const out: WatchRange[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const s = Number(item[0]);
      const e = Number(item[1]);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
        out.push([Math.floor(s), Math.ceil(e)]);
      }
    }
  }
  return mergeWatchRanges(out, []);
}
