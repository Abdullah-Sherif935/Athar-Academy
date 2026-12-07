import type { LessonWatchProgress } from '../../../utils/watchTracker';
import { LessonPlayer } from './player/LessonPlayer';
import { normalizeVideoProvider, type VideoProvider } from './player/types';

export interface AtharVideoPlayerProps {
  provider?: VideoProvider | string;
  videoId?: string;
  videoRef?: string;
  posterUrl?: string | null;
  lessonTitle: string;
  courseCode?: string;
  initialSeconds?: number;
  expectedDurationSeconds?: number;
  initialWatchProgress?: LessonWatchProgress;
  hasNextLesson?: boolean;
  onNextLesson?: () => void;
  onSavePosition?: (seconds: number) => void;
  onPlaybackTimeChange?: (seconds: number) => void;
  onWatchProgressChange?: (progress: LessonWatchProgress) => void;
  onWatchProgressSave?: (progress: LessonWatchProgress, playbackSeconds: number) => void;
}

export function AtharVideoPlayer({
  provider,
  videoId,
  videoRef,
  posterUrl,
  lessonTitle,
  courseCode,
  initialSeconds = 0,
  expectedDurationSeconds,
  initialWatchProgress,
  hasNextLesson = false,
  onNextLesson,
  onSavePosition,
  onPlaybackTimeChange,
  onWatchProgressChange,
  onWatchProgressSave,
}: AtharVideoPlayerProps) {
  return (
    <LessonPlayer
      provider={normalizeVideoProvider(provider)}
      videoRef={videoRef || videoId}
      posterUrl={posterUrl}
      lessonTitle={lessonTitle}
      courseCode={courseCode}
      initialSeconds={initialSeconds}
      expectedDurationSeconds={expectedDurationSeconds}
      initialWatchProgress={initialWatchProgress}
      hasNextLesson={hasNextLesson}
      onNextLesson={onNextLesson}
      onSavePosition={onSavePosition}
      onPlaybackTimeChange={onPlaybackTimeChange}
      onWatchProgressChange={onWatchProgressChange}
      onWatchProgressSave={onWatchProgressSave}
    />
  );
}
