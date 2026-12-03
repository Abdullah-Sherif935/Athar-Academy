import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useId } from 'react';

export function formatPlayerTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface PlayerControlsProps {
  isAr: boolean;
  isReady: boolean;
  isPlaying: boolean;
  visible: boolean;
  currentTime: number;
  duration: number;
  isMuted: boolean;
  volume: number;
  playbackRate: number;
  availableRates: number[];
  captionsEnabled: boolean;
  isFullscreen: boolean;
  onTogglePlay: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekDelta: (delta: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onRateChange: (rate: number) => void;
  onToggleCaptions: () => void;
  onToggleFullscreen: () => void;
  onInteract: () => void;
}

export function PlayerControls({
  isAr,
  isReady,
  isPlaying,
  visible,
  currentTime,
  duration,
  isMuted,
  volume,
  playbackRate,
  availableRates,
  captionsEnabled,
  isFullscreen,
  onTogglePlay,
  onSeekTo,
  onSeekDelta,
  onToggleMute,
  onVolumeChange,
  onRateChange,
  onToggleCaptions,
  onToggleFullscreen,
  onInteract,
}: PlayerControlsProps) {
  const speedSelectId = useId();
  const maxDuration = Math.max(duration, currentTime, 1);

  return (
    <div
      className={`athar-lp__controls${visible ? '' : ' athar-lp__controls--hidden'}`}
      onMouseMove={onInteract}
      onFocus={onInteract}
      onClick={(e) => {
        e.stopPropagation();
        onInteract();
      }}
    >
      {/* Timeline Scrubber (always LTR time progression) */}
      <div className="athar-lp__timeline">
        <span className="athar-lp__time">{formatPlayerTime(currentTime)}</span>
        <input
          type="range"
          className="athar-lp__scrubber"
          min={0}
          max={maxDuration}
          step={1}
          value={Math.min(currentTime, maxDuration)}
          disabled={!isReady || duration <= 0}
          aria-label={isAr ? 'شريط التقديم والترجيع' : 'Seek playback timeline'}
          aria-valuetext={`${formatPlayerTime(currentTime)} / ${duration > 0 ? formatPlayerTime(duration) : '--:--'}`}
          onChange={(e) => onSeekTo(Number(e.target.value))}
        />
        <span className="athar-lp__time">
          {duration > 0 ? formatPlayerTime(duration) : '--:--'}
        </span>
      </div>

      {/* Action Bar (balanced 2-row layout on mobile, single-row on desktop) */}
      <div className="athar-lp__bar">
        <div className="athar-lp__group athar-lp__group--transport">
          <button
            type="button"
            className="athar-lp__btn"
            disabled={!isReady}
            onClick={() => onSeekDelta(-10)}
            aria-label={isAr ? 'رجوع 10 ثوانٍ' : 'Rewind 10 seconds'}
            title={isAr ? 'رجوع 10 ثوانٍ' : 'Rewind 10s'}
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span className="ltr-inline">-10s</span>
          </button>

          <button
            type="button"
            className="athar-lp__btn athar-lp__btn--primary athar-lp__btn--play"
            onClick={onTogglePlay}
            aria-pressed={isPlaying}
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
            {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
          </button>

          <button
            type="button"
            className="athar-lp__btn"
            disabled={!isReady}
            onClick={() => onSeekDelta(10)}
            aria-label={isAr ? 'تقديم 10 ثوانٍ' : 'Forward 10 seconds'}
            title={isAr ? 'تقديم 10 ثوانٍ' : 'Forward 10s'}
          >
            <RotateCw size={15} aria-hidden="true" />
            <span className="ltr-inline">+10s</span>
          </button>
        </div>

        <div className="athar-lp__group athar-lp__group--utility">
          <div className="athar-lp__volume-wrap">
            <button
              type="button"
              className="athar-lp__btn"
              disabled={!isReady}
              onClick={onToggleMute}
              aria-pressed={isMuted || volume === 0}
              aria-label={
                isMuted || volume === 0
                  ? isAr
                    ? 'إلغاء كتم الصوت'
                    : 'Unmute'
                  : isAr
                    ? 'كتم الصوت'
                    : 'Mute'
              }
            >
              {isMuted || volume === 0 ? (
                <VolumeX size={16} aria-hidden="true" />
              ) : (
                <Volume2 size={16} aria-hidden="true" />
              )}
            </button>

            <input
              type="range"
              className="athar-lp__volume-slider"
              min={0}
              max={100}
              step={5}
              value={isMuted ? 0 : volume}
              disabled={!isReady}
              aria-label={isAr ? 'مستوى الصوت' : 'Volume'}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
            />
          </div>

          <button
            type="button"
            className={`athar-lp__btn${captionsEnabled ? ' athar-lp__btn--active' : ''}`}
            disabled={!isReady}
            onClick={onToggleCaptions}
            aria-pressed={captionsEnabled}
            aria-label={
              captionsEnabled
                ? isAr
                  ? 'إيقاف الترجمة'
                  : 'Turn off captions'
                : isAr
                  ? 'تفعيل الترجمة'
                  : 'Turn on captions'
            }
            title={
              captionsEnabled
                ? isAr
                  ? 'إيقاف الترجمة (CC)'
                  : 'Turn off captions (CC)'
                : isAr
                  ? 'تفعيل الترجمة (CC)'
                  : 'Turn on captions (CC)'
            }
          >
            <Subtitles size={16} aria-hidden="true" />
            <span className="ltr-inline">CC</span>
          </button>

          <label htmlFor={speedSelectId} className="sr-only">
            {isAr ? 'سرعة التشغيل' : 'Playback speed'}
          </label>
          <select
            id={speedSelectId}
            className="athar-lp__speed"
            value={playbackRate}
            disabled={!isReady}
            aria-label={isAr ? 'سرعة التشغيل' : 'Playback speed'}
            onChange={(e) => onRateChange(Number(e.target.value))}
          >
            {availableRates.map((rate) => (
              <option key={rate} value={rate}>
                {rate}x
              </option>
            ))}
          </select>

          <button
            type="button"
            className="athar-lp__btn"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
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
              <Minimize2 size={16} aria-hidden="true" />
            ) : (
              <Maximize2 size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
