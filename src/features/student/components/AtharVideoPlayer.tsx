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
  hasNextLesson?: boolean;
  onNextLesson?: () => void;
  onSavePosition?: (seconds: number) => void;
  onPlaybackTimeChange?: (seconds: number) => void;
}

export function AtharVideoPlayer({
  provider,
  videoId,
  videoRef,
  posterUrl,
  lessonTitle,
  courseCode,
  initialSeconds = 0,
  hasNextLesson = false,
  onNextLesson,
  onSavePosition,
  onPlaybackTimeChange,
}: AtharVideoPlayerProps) {
  return (
    <LessonPlayer
      provider={normalizeVideoProvider(provider)}
      videoRef={videoRef || videoId}
      posterUrl={posterUrl}
      lessonTitle={lessonTitle}
      courseCode={courseCode}
      initialSeconds={initialSeconds}
      hasNextLesson={hasNextLesson}
      onNextLesson={onNextLesson}
      onSavePosition={onSavePosition}
      onPlaybackTimeChange={onPlaybackTimeChange}
    />
  );
}
