export type VideoProvider = 'youtube' | 'r2' | 'bunny' | 'mp4';

export type PlayerPlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

export type PlayerAdapterEventMap = {
  ready: { duration: number; availableRates: number[]; volume: number; muted: boolean };
  stateChange: { state: PlayerPlaybackState };
  rateChange: { rate: number };
  error: { code: number; message: string };
};

export type PlayerAdapterEventName = keyof PlayerAdapterEventMap;

export interface VideoPlayerAdapter {
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setRate: (rate: number) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setCaptionsEnabled: (enabled: boolean) => void;
  getVolume: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getAvailableRates: () => number[];
  on: <K extends PlayerAdapterEventName>(
    event: K,
    handler: (payload: PlayerAdapterEventMap[K]) => void,
  ) => () => void;
  destroy: () => void;
}

/**
 * Maps legacy or current DB `video_provider` values to the normalized
 * `VideoProvider` union so existing lessons work seamlessly.
 */
export function normalizeVideoProvider(raw: string | undefined | null): VideoProvider {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === 'r2') return 'r2';
  if (val === 'bunny') return 'bunny';
  if (val === 'mp4' || val === 'custom_hls') return 'mp4';
  return 'youtube';
}
