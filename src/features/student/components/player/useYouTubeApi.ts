import { useCallback, useRef } from 'react';
import { loadYouTubeIframeApi, type YTNamespace } from '../../../../utils/youtubeIframeApi';

/**
 * React hook wrapping the global singleton YouTube IFrame Player API loader.
 * Ensures the script is injected at most once across mounts and allows safe retries.
 */
export function useYouTubeApi() {
  const apiRef = useRef<YTNamespace | null>(
    typeof window !== 'undefined' && window.YT?.Player ? window.YT : null,
  );

  const ensureLoaded = useCallback(async (): Promise<YTNamespace> => {
    if (apiRef.current) return apiRef.current;
    const yt = await loadYouTubeIframeApi();
    apiRef.current = yt;
    return yt;
  }, []);

  return { ensureLoaded };
}
