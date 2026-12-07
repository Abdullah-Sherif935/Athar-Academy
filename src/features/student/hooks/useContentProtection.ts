import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  logContentProtectionEvent,
  type ContentProtectionEventType,
} from '../../../services/contentProtectionService';

export type ProtectionShieldReason = 'screenshot' | 'tab_hidden' | null;

const SCREENSHOT_SHIELD_MS = 2500;
const LOG_DEDUPE_WINDOW_MS = 20_000;

export interface UseContentProtectionOptions {
  enabled: boolean;
  containerRef: RefObject<HTMLDivElement | null>;
  isPlaying: boolean;
  onPausePlayback: () => void;
  courseId?: string;
  lessonId?: string;
}

export interface UseContentProtectionResult {
  shieldVisible: boolean;
  shieldReason: ProtectionShieldReason;
  dismissShield: () => void;
}

function isScreenshotShortcut(event: KeyboardEvent): boolean {
  if (event.key === 'PrintScreen' || event.code === 'PrintScreen') {
    return true;
  }

  // macOS: Cmd+Shift+3 / 4 / 5  |  Windows Snipping Tool: Win+Shift+S
  if (event.metaKey && event.shiftKey) {
    const key = event.key;
    const code = event.code;
    if (
      key === '3' ||
      key === '4' ||
      key === '5' ||
      code === 'Digit3' ||
      code === 'Digit4' ||
      code === 'Digit5' ||
      key === 'S' ||
      key === 's' ||
      code === 'KeyS'
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Lightweight, non-distracting content protection hook for the student LessonPlayer.
 *
 * IMPORTANT: Uses `document.visibilitychange` rather than `window.blur` so clicking
 * or interacting with the embedded player iframe or controls never causes false positives.
 */
export function useContentProtection({
  enabled,
  containerRef,
  isPlaying,
  onPausePlayback,
  courseId,
  lessonId,
}: UseContentProtectionOptions): UseContentProtectionResult {
  const [shieldVisible, setShieldVisible] = useState(false);
  const [shieldReason, setShieldReason] = useState<ProtectionShieldReason>(null);

  const isPlayingRef = useRef(isPlaying);
  const onPauseRef = useRef(onPausePlayback);
  const shieldTimerRef = useRef<number | null>(null);
  const lastLoggedRef = useRef<Partial<Record<ContentProtectionEventType, number>>>({});

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    onPauseRef.current = onPausePlayback;
  }, [onPausePlayback]);

  const clearShieldTimer = useCallback(() => {
    if (shieldTimerRef.current !== null) {
      window.clearTimeout(shieldTimerRef.current);
      shieldTimerRef.current = null;
    }
  }, []);

  const logEventDeduped = useCallback(
    (eventType: ContentProtectionEventType) => {
      if (!enabled) return;
      const now = Date.now();
      const last = lastLoggedRef.current[eventType] ?? 0;
      if (now - last < LOG_DEDUPE_WINDOW_MS) return;
      lastLoggedRef.current[eventType] = now;
      logContentProtectionEvent({ courseId, lessonId, eventType });
    },
    [courseId, enabled, lessonId],
  );

  const dismissShield = useCallback(() => {
    clearShieldTimer();
    setShieldVisible(false);
    setShieldReason(null);
  }, [clearShieldTimer]);

  const triggerScreenshotShield = useCallback(() => {
    clearShieldTimer();
    onPauseRef.current();
    setShieldReason('screenshot');
    setShieldVisible(true);
    logEventDeduped('screenshot_key');

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText('').catch(() => {
          // Silently ignore clipboard permission denial
        });
      }
    } catch {
      // Silently ignore
    }

    shieldTimerRef.current = window.setTimeout(() => {
      shieldTimerRef.current = null;
      setShieldVisible(false);
      setShieldReason(null);
    }, SCREENSHOT_SHIELD_MS);
  }, [clearShieldTimer, logEventDeduped]);

  // Reset shield if protection is disabled or lesson changes
  useEffect(() => {
    if (!enabled) {
      dismissShield();
    }
  }, [dismissShield, enabled, lessonId]);

  useEffect(() => {
    return () => {
      clearShieldTimer();
    };
  }, [clearShieldTimer]);

  // 1. Prevent contextmenu & dragstart on the player container
  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    if (!container) return;

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      logEventDeduped('context_menu');
    };

    const handleDragStart = (event: DragEvent) => {
      event.preventDefault();
    };

    container.addEventListener('contextmenu', handleContextMenu);
    container.addEventListener('dragstart', handleDragStart);
    return () => {
      container.removeEventListener('contextmenu', handleContextMenu);
      container.removeEventListener('dragstart', handleDragStart);
    };
  }, [containerRef, enabled, logEventDeduped]);

  // 2. Screenshot key & OS shortcut detection (never blocks player shortcuts)
  useEffect(() => {
    if (!enabled) return;

    const handleKey = (event: KeyboardEvent) => {
      if (!isScreenshotShortcut(event)) return;
      triggerScreenshotShield();
    };

    window.addEventListener('keydown', handleKey);
    window.addEventListener('keyup', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('keyup', handleKey);
    };
  }, [enabled, triggerScreenshotShield]);

  // 3. Tab hidden detection via document.visibilitychange ONLY (no window.blur)
  useEffect(() => {
    if (!enabled) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && isPlayingRef.current) {
        clearShieldTimer();
        onPauseRef.current();
        setShieldReason('tab_hidden');
        setShieldVisible(true);
        logEventDeduped('tab_hidden');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearShieldTimer, enabled, logEventDeduped]);

  return {
    shieldVisible,
    shieldReason,
    dismissShield,
  };
}
