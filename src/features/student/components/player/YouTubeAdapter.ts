import {
  YT_PLAYER_STATE,
  type YTNamespace,
  type YTPlayerInstance,
} from '../../../../utils/youtubeIframeApi';
import type {
  PlayerAdapterEventMap,
  PlayerAdapterEventName,
  PlayerPlaybackState,
  VideoPlayerAdapter,
} from './types';

function mapYouTubeError(code: number, isAr: boolean): string {
  switch (code) {
    case 2:
      return isAr
        ? 'معرّف الفيديو غير صالح. يرجى إبلاغ المدرب.'
        : 'Invalid video reference. Please notify the instructor.';
    case 5:
      return isAr
        ? 'تعذر تشغيل الفيديو في هذا المتصفح. جرّب إعادة المحاولة.'
        : 'Video playback error in this browser. Please retry.';
    case 100:
      return isAr
        ? 'هذا الفيديو غير متاح حاليًا أو تم تعيينه كخاص.'
        : 'This lesson video is currently unavailable or set to private.';
    case 101:
    case 150:
      return isAr
        ? 'تم تعطيل التضمين لهذا الفيديو. يرجى إبلاغ المدرب بتفعيل خيار السماح بالتضمين.'
        : 'Embedding is disabled for this video. Please ask the instructor to allow embedding.';
    default:
      return isAr
        ? 'تعذر تحميل فيديو الدرس. تحقق من اتصال الإنترنت وأعد المحاولة.'
        : 'Unable to load the lesson video. Check your connection and retry.';
  }
}

function mapYtState(data: number): PlayerPlaybackState {
  switch (data) {
    case YT_PLAYER_STATE.PLAYING:
      return 'playing';
    case YT_PLAYER_STATE.PAUSED:
      return 'paused';
    case YT_PLAYER_STATE.BUFFERING:
      return 'buffering';
    case YT_PLAYER_STATE.ENDED:
      return 'ended';
    case YT_PLAYER_STATE.CUED:
    case YT_PLAYER_STATE.UNSTARTED:
    default:
      return 'paused';
  }
}

export interface CreateYouTubeAdapterOptions {
  YT: YTNamespace;
  mountElement: HTMLElement;
  videoId: string;
  locale: 'ar' | 'en';
  startSeconds?: number;
}

export function createYouTubeAdapter({
  YT,
  mountElement,
  videoId,
  locale,
  startSeconds = 0,
}: CreateYouTubeAdapterOptions): VideoPlayerAdapter {
  const listeners = new Map<PlayerAdapterEventName, Set<(payload: unknown) => void>>();
  let destroyed = false;
  let player: YTPlayerInstance | null = null;
  let captionsEnabled = false;

  const applyCaptionsState = (enabled: boolean) => {
    if (destroyed || !player) return;
    try {
      if (enabled) {
        player.loadModule?.('captions');
        player.setOption?.('captions', 'track', { languageCode: locale });
      } else {
        player.setOption?.('captions', 'track', {});
        player.unloadModule?.('captions');
        player.unloadModule?.('cc');
      }
    } catch {
      // ignore if captions module is unavailable for this video
    }
  };

  const emit = <K extends PlayerAdapterEventName>(
    event: K,
    payload: PlayerAdapterEventMap[K],
  ) => {
    if (destroyed) return;
    const set = listeners.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(payload);
      } catch {
        // isolate subscriber errors
      }
    });
  };

  mountElement.innerHTML = '';
  const targetDiv = document.createElement('div');
  mountElement.appendChild(targetDiv);

  const safeStart = Math.max(0, Math.floor(startSeconds));

  player = new YT.Player(targetDiv, {
    host: 'https://www.youtube-nocookie.com',
    width: '100%',
    height: '100%',
    videoId,
    playerVars: {
      controls: 0,
      cc_load_policy: 0,
      rel: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,
      playsinline: 1,
      autoplay: 1,
      enablejsapi: 1,
      hl: locale,
      origin: window.location.origin,
      ...(safeStart > 0 ? { start: safeStart } : {}),
    },
    events: {
      onReady: ({ target }) => {
        if (destroyed) return;
        player = target;
        try {
          const iframe = target.getIframe();
          if (iframe) {
            iframe.setAttribute('tabindex', '-1');
            iframe.setAttribute('aria-hidden', 'true');
            iframe.setAttribute(
              'allow',
              'autoplay; encrypted-media; picture-in-picture; fullscreen',
            );
          }
        } catch {
          // ignore optional iframe attribute errors
        }
        let duration = 0;
        let availableRates = [0.5, 0.75, 1, 1.25, 1.5, 2];
        let volume = 100;
        let muted = false;
        try {
          const dur = target.getDuration();
          if (Number.isFinite(dur) && dur > 0) duration = dur;
          const rates = target.getAvailablePlaybackRates();
          if (Array.isArray(rates) && rates.length > 0) availableRates = rates;
          volume = target.getVolume();
          muted = target.isMuted();
        } catch {
          // ignore getter errors
        }
        emit('ready', { duration, availableRates, volume, muted });
        // Ensure auto-captions stay OFF by default unless student enables CC
        applyCaptionsState(captionsEnabled);
      },
      onStateChange: ({ data }) => {
        if (destroyed) return;
        if (data === YT_PLAYER_STATE.PLAYING && !captionsEnabled) {
          applyCaptionsState(false);
        }
        emit('stateChange', { state: mapYtState(data) });
      },
      onPlaybackRateChange: ({ data }) => {
        if (destroyed || !Number.isFinite(data)) return;
        emit('rateChange', { rate: data });
      },
      onError: ({ data }) => {
        if (destroyed) return;
        emit('error', {
          code: data,
          message: mapYouTubeError(data, locale === 'ar'),
        });
      },
    },
  });

  return {
    play: () => {
      if (destroyed) return;
      try {
        player?.playVideo();
      } catch {
        // ignore
      }
    },
    pause: () => {
      if (destroyed) return;
      try {
        player?.pauseVideo();
      } catch {
        // ignore
      }
    },
    seek: (seconds: number) => {
      if (destroyed) return;
      try {
        player?.seekTo(Math.max(0, seconds), true);
      } catch {
        // ignore
      }
    },
    setRate: (rate: number) => {
      if (destroyed) return;
      try {
        player?.setPlaybackRate(rate);
      } catch {
        // ignore
      }
    },
    setVolume: (volume: number) => {
      if (destroyed) return;
      try {
        player?.setVolume(Math.max(0, Math.min(100, volume)));
      } catch {
        // ignore
      }
    },
    mute: () => {
      if (destroyed) return;
      try {
        player?.mute();
      } catch {
        // ignore
      }
    },
    unMute: () => {
      if (destroyed) return;
      try {
        player?.unMute();
      } catch {
        // ignore
      }
    },
    isMuted: () => {
      if (destroyed) return false;
      try {
        return Boolean(player?.isMuted());
      } catch {
        return false;
      }
    },
    setCaptionsEnabled: (enabled: boolean) => {
      captionsEnabled = enabled;
      applyCaptionsState(enabled);
    },
    getVolume: () => {
      if (destroyed) return 100;
      try {
        const v = player?.getVolume();
        return typeof v === 'number' && Number.isFinite(v) ? v : 100;
      } catch {
        return 100;
      }
    },
    getCurrentTime: () => {
      if (destroyed) return 0;
      try {
        const t = player?.getCurrentTime();
        return typeof t === 'number' && Number.isFinite(t) ? t : 0;
      } catch {
        return 0;
      }
    },
    getDuration: () => {
      if (destroyed) return 0;
      try {
        const d = player?.getDuration();
        return typeof d === 'number' && Number.isFinite(d) ? d : 0;
      } catch {
        return 0;
      }
    },
    getAvailableRates: () => {
      if (destroyed) return [0.5, 0.75, 1, 1.25, 1.5, 2];
      try {
        const rates = player?.getAvailablePlaybackRates();
        return Array.isArray(rates) && rates.length > 0 ? rates : [0.5, 0.75, 1, 1.25, 1.5, 2];
      } catch {
        return [0.5, 0.75, 1, 1.25, 1.5, 2];
      }
    },
    on: (event, handler) => {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      const wrapped = handler as (payload: unknown) => void;
      set.add(wrapped);
      return () => {
        set?.delete(wrapped);
      };
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      listeners.clear();
      if (player) {
        try {
          player.destroy();
        } catch {
          // ignore destroy errors
        }
        player = null;
      }
      mountElement.innerHTML = '';
    },
  };
}
