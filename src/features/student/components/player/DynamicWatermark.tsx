import { useEffect, useId, useMemo, useState } from 'react';

/** Toggleable ultra-faint tiled short-ID pattern to resist video cropping. */
export const ENABLE_TILED_WATERMARK = true;

const MIN_HOLD_MS = 25_000;
const MAX_HOLD_MS = 40_000;
const FADE_DURATION_MS = 1_000;

interface WatermarkPosition {
  /** Horizontal anchor (%) within stage safe zone */
  x: number;
  /** Vertical anchor (%) within stage safe zone (14%..74% keeps >=12% top & >=22% bottom clear) */
  y: number;
}

function randomInRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickNextPosition(prev?: WatermarkPosition): WatermarkPosition {
  for (let i = 0; i < 6; i += 1) {
    const next: WatermarkPosition = {
      x: Math.round(randomInRange(8, 92)),
      y: Math.round(randomInRange(14, 74)),
    };
    if (!prev) return next;
    const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
    if (dist >= 18) return next;
  }
  return {
    x: Math.round(randomInRange(10, 90)),
    y: Math.round(randomInRange(16, 72)),
  };
}

function formatTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface DynamicWatermarkProps {
  /** Render only for authenticated students viewing a lesson. */
  enabled: boolean;
  studentName: string;
  studentEmail: string;
  userId: string;
  isFullscreen?: boolean;
}

export function DynamicWatermark({
  enabled,
  studentName,
  studentEmail,
  userId,
  isFullscreen = false,
}: DynamicWatermarkProps) {
  const patternId = useId();
  const [pos, setPos] = useState<WatermarkPosition>(() => pickNextPosition());
  const [fadingOut, setFadingOut] = useState(false);

  const shortCode = useMemo(() => {
    const cleaned = userId.trim();
    return cleaned ? `ID: ${cleaned.slice(0, 8).toUpperCase()}` : '';
  }, [userId]);

  const todayLabel = useMemo(() => formatTodayIso(), []);

  const watermarkLine = useMemo(() => {
    const parts = [studentName.trim(), studentEmail.trim(), shortCode, todayLabel].filter(Boolean);
    return parts.join(' · ');
  }, [shortCode, studentEmail, studentName, todayLabel]);

  useEffect(() => {
    if (!enabled) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let holdTimer: number | null = null;
    let fadeTimer: number | null = null;
    let active = true;

    const scheduleNext = () => {
      const waitMs = Math.round(randomInRange(MIN_HOLD_MS, MAX_HOLD_MS));
      holdTimer = window.setTimeout(() => {
        if (!active) return;

        if (prefersReducedMotion) {
          setPos((prev) => pickNextPosition(prev));
          scheduleNext();
          return;
        }

        setFadingOut(true);
        fadeTimer = window.setTimeout(() => {
          if (!active) return;
          setPos((prev) => pickNextPosition(prev));
          setFadingOut(false);
          scheduleNext();
        }, FADE_DURATION_MS);
      }, waitMs);
    };

    scheduleNext();

    return () => {
      active = false;
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
    };
  }, [enabled]);

  if (!enabled || !watermarkLine) return null;

  return (
    <div
      className={`athar-lp__wm-layer${isFullscreen ? ' athar-lp__wm-layer--fs' : ''}`}
      aria-hidden="true"
    >
      {ENABLE_TILED_WATERMARK && shortCode ? (
        <svg className="athar-lp__wm-tile" width="100%" height="100%" aria-hidden="true">
          <defs>
            <pattern
              id={patternId}
              width="240"
              height="140"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-20)"
            >
              <text
                x="120"
                y="76"
                textAnchor="middle"
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth="1.2"
                paintOrder="stroke"
                fontSize="13"
                fontWeight="600"
                letterSpacing="1.2"
                fontFamily="Inter, system-ui, sans-serif"
              >
                {shortCode}
              </text>
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${patternId})`} />
        </svg>
      ) : null}

      <div
        className={`athar-lp__wm-text${fadingOut ? ' athar-lp__wm-text--hidden' : ''}`}
        style={{
          left: `${pos.x}%`,
          top: `${pos.y}%`,
          transform: `translate(-${pos.x}%, -${pos.y}%)`,
        }}
      >
        <bdi>{watermarkLine}</bdi>
      </div>
    </div>
  );
}
