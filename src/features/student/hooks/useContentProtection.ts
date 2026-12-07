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

  // 2. Screenshot key & OS shortcut detection (capture phase so fullscreen never misses it)
  useEffect(() => {
    if (!enabled) return;

    const handleKey = (event: KeyboardEvent) => {
      if (!isScreenshotShortcut(event)) return;
      triggerScreenshotShield();
    };

    window.addEventListener('keydown', handleKey, { capture: true });
    window.addEventListener('keyup', handleKey, { capture: true });
    document.addEventListener('keydown', handleKey, { capture: true });
    document.addEventListener('keyup', handleKey, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKey, { capture: true });
      window.removeEventListener('keyup', handleKey, { capture: true });
      document.removeEventListener('keydown', handleKey, { capture: true });
      document.removeEventListener('keyup', handleKey, { capture: true });
    };
  }, [enabled, triggerScreenshotShield]);

  // 3. Re-focus player wrapper on fullscreen enter/exit so keyboard focus never gets stuck in an iframe
  useEffect(() => {
    if (!enabled) return;
    const handleFullscreenChange = () => {
      const container = containerRef.current;
      if (!container) return;
      if (!container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '-1');
      }
      window.setTimeout(() => {
        container.focus({ preventScroll: true });
      }, 60);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [containerRef, enabled]);

  // 4. Tab hidden & OS Snipping-Tool focus-loss detection (guards against iframe false positives)
  useEffect(() => {
    if (!enabled) return;
    let blurTimer: number | null = null;

    const triggerFocusLossShield = () => {
      clearShieldTimer();
      onPauseRef.current();
      setShieldReason('tab_hidden');
      setShieldVisible(true);
      logEventDeduped('tab_hidden');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && (isPlayingRef.current || document.fullscreenElement)) {
        triggerFocusLossShield();
      }
    };

    const handleWindowBlur = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        // Ignore clicks into embedded cross-origin iframes or focus staying within our window
        if (document.activeElement?.tagName === 'IFRAME') return;
        if (document.hasFocus()) return;
        if (isPlayingRef.current || document.fullscreenElement) {
          triggerFocusLossShield();
        }
      }, 120);
    };

    const handleWindowFocus = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [clearShieldTimer, enabled, logEventDeduped]);

  return {
    shieldVisible,
    shieldReason,
    dismissShield,
  };
}
