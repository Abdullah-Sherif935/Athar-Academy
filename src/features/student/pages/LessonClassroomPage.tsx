import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FolderSearch,
  Lock,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { Alert, Badge, Button, Card, EmptyState, Textarea } from '../../../components/ui';
import { getSignedResourceUrl } from '../../../services/lmsService';
import { formatDurationClock, getLessonDurationSeconds } from '../../../utils/videoDuration';
import {
  calculateWatchPercent,
  lessonRequiresVideoWatch,
  REQUIRED_VIDEO_WATCH_PERCENT,
  type LessonWatchProgress,
} from '../../../utils/watchTracker';
import { AtharVideoPlayer } from '../components/AtharVideoPlayer';
import { CurriculumSidebar } from '../components/CurriculumSidebar';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function LessonClassroomPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const navigate = useNavigate();
  const { t, locale, dir } = useI18n();
  const { courses, isHydratingLiveData, getCourseDbId } = usePlatformDemo();
  const {
    enrolledCourses,
    isLessonUnlocked,
    toggleLessonComplete,
    lessonNotes,
    saveLessonNote,
    playbackPositions,
    savePlaybackPosition,
    watchProgressByLesson,
    saveWatchProgress,
  } = useStudentDemo();

  const course = courses.find((c) => c.slug === courseId);
  const record = enrolledCourses.find((e) => e.courseSlug === courseId);
  const noteKey = `${courseId}:${lessonId}`;
  const [draftNote, setDraftNote] = useState(lessonNotes[noteKey] ?? '');
  const [noteSaved, setNoteSaved] = useState(false);
  const [resourceAlert, setResourceAlert] = useState(false);
  const [watchGateAlert, setWatchGateAlert] = useState<string | null>(null);
  const savedSeconds = playbackPositions[noteKey] ?? 0;
  const savedWatch = watchProgressByLesson[noteKey];
  const [liveWatch, setLiveWatch] = useState<LessonWatchProgress | null>(savedWatch ?? null);

  useEffect(() => {
    setDraftNote(lessonNotes[noteKey] ?? '');
    setNoteSaved(false);
    setResourceAlert(false);
    setWatchGateAlert(null);
  }, [noteKey, lessonNotes]);

  useEffect(() => {
    setLiveWatch(watchProgressByLesson[noteKey] ?? null);
  }, [noteKey, watchProgressByLesson]);

  if (!course || !record) {
    if (isHydratingLiveData) {
      return (
        <div
          className="details-stack"
          style={{ paddingBlock: 64, alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}
          role="status"
          aria-live="polite"
        >
          <div className="athar-lp__spinner" aria-hidden="true" />
          <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
            {locale === 'ar' ? 'جارٍ تحميل الدرس...' : 'Loading lesson...'}
          </p>
        </div>
      );
    }
    return (
      <EmptyState
        icon={<FolderSearch size={24} />}
        title={t('student.courseOverview.notEnrolledTitle')}
        description={t('student.courseOverview.notEnrolledDesc')}
        action={
          <Link to="/student/my-learning" className="ui-btn ui-btn--primary ui-btn--md">
            {t('student.nav.myLearning')}
          </Link>
        }
      />
    );
  }

  const allLessons = course.modules.flatMap((mod) =>
    mod.lessons.filter((l) => l.status === 'published' && !l.isHiddenByAdmin),
  );
  const currentLesson = allLessons.find((l) => l.id === lessonId) ?? allLessons[0];
  const flatIds = allLessons.map((l) => l.id);
  const currentIdx = currentLesson ? flatIds.indexOf(currentLesson.id) : -1;
  const prevId = currentIdx > 0 ? flatIds[currentIdx - 1] : null;
  const nextId = currentIdx >= 0 && currentIdx < flatIds.length - 1 ? flatIds[currentIdx + 1] : null;

  if (!currentLesson) return null;

  const isCompleted = record.completedLessonIds.includes(currentLesson.id);
  const unlocked = isLessonUnlocked(course.slug, currentLesson.id);
  const nextUnlocked = nextId ? isLessonUnlocked(course.slug, nextId) : false;
  const lessonDurationSeconds = getLessonDurationSeconds(currentLesson);
  const requiresVideoWatch = lessonRequiresVideoWatch(currentLesson);
  const savedClampedSec = Math.min(lessonDurationSeconds, savedWatch?.watchedSeconds ?? 0);
  const liveClampedSec = Math.min(lessonDurationSeconds, liveWatch?.watchedSeconds ?? 0);
  const effectiveWatchedSeconds = Math.max(savedClampedSec, liveClampedSec);
  const derivedWatchPercent = calculateWatchPercent(effectiveWatchedSeconds, lessonDurationSeconds);
  const currentWatchPercent = isCompleted
    ? 100
    : Math.max(
        savedWatch?.watchPercent ?? 0,
        liveWatch?.watchPercent ?? 0,
        derivedWatchPercent,
      );
  const canMarkComplete =
    isCompleted || !requiresVideoWatch || currentWatchPercent >= REQUIRED_VIDEO_WATCH_PERCENT;

  const PrevArrow = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const NextArrow = dir === 'rtl' ? ArrowLeft : ArrowRight;

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={currentLesson.title[locale]}
        breadcrumbs={[
          { label: t('student.nav.myLearning'), to: '/student/my-learning' },
          { label: course.title[locale], to: `/student/courses/${course.slug}` },
          { label: currentLesson.title[locale] },
        ]}
      />

      <div className="classroom-layout">
        <div className="details-stack">
          {!unlocked ? (
            <Alert variant="warning" title={t('student.classroom.lockedBannerTitle')}>
              {t('student.classroom.lockedBannerBody')}
            </Alert>
          ) : currentLesson.isVideoHiddenByAdmin ? (
            <Alert
              variant="warning"
              title={
                locale === 'ar'
                  ? 'الفيديو غير متاح مؤقتًا قيد المراجعة'
                  : 'Video Temporarily Hidden During Review'
              }
            >
              {locale === 'ar'
                ? 'تم إخفاء فيديو هذا الدرس مؤقتًا بواسطة إدارة المنصة للمراجعة. يمكنك متابعة النص التعليمي والمرفقات المتاحة.'
                : 'The video for this lesson has been temporarily hidden by Platform Administration for review. Other available lesson materials remain accessible.'}
            </Alert>
          ) : (
            <AtharVideoPlayer
              provider={currentLesson.videoProvider}
              videoId={currentLesson.videoSourceId}
              videoRef={currentLesson.videoRef || currentLesson.videoSourceId || currentLesson.videoUrl}
              posterUrl={currentLesson.posterUrl}
              lessonTitle={currentLesson.title[locale]}
              courseCode={course.code}
              courseId={getCourseDbId(course.slug)}
              lessonId={currentLesson.id}
              initialSeconds={savedSeconds}
              expectedDurationSeconds={lessonDurationSeconds}
              initialWatchProgress={savedWatch}
              hasNextLesson={Boolean(nextId && nextUnlocked)}
              onNextLesson={() => {
                if (nextId && nextUnlocked) {
                  navigate(`/student/courses/${course.slug}/lessons/${nextId}`);
                }
              }}
              onSavePosition={(sec) => {
                savePlaybackPosition(course.slug, currentLesson.id, sec);
              }}
              onWatchProgressChange={(progress) => {
                setLiveWatch(progress);
                if (progress.watchPercent >= REQUIRED_VIDEO_WATCH_PERCENT) {
                  setWatchGateAlert(null);
                }
              }}
              onWatchProgressSave={(progress, sec) => {
                setLiveWatch(progress);
                saveWatchProgress(course.slug, currentLesson.id, progress, sec);
              }}
            />
          )}

          {/* Action Bar */}
          <Card>
            <div className="classroom-action-row">
              <Button
                variant={isCompleted ? 'secondary' : canMarkComplete ? 'primary' : 'secondary'}
                size="md"
                disabled={!unlocked || !canMarkComplete}
                title={
                  !canMarkComplete
                    ? locale === 'ar'
                      ? `يجب مشاهدة ${REQUIRED_VIDEO_WATCH_PERCENT}% على الأقل من الفيديو لإتمام الدرس (تمت مشاهدة ${currentWatchPercent}%)`
                      : `Watch at least ${REQUIRED_VIDEO_WATCH_PERCENT}% of the video to complete this lesson (${currentWatchPercent}% watched)`
                    : undefined
                }
                onClick={() => {
                  const res = toggleLessonComplete(course.slug, currentLesson.id);
                  if (!res.ok && res.reason === 'watch_threshold') {
                    setWatchGateAlert(
                      locale === 'ar'
                        ? `يجب مشاهدة ${REQUIRED_VIDEO_WATCH_PERCENT}% على الأقل من فيديو الدرس قبل إتمامه (تمت مشاهدة ${res.watchPercent ?? 0}% فقط).`
                        : `You must watch at least ${REQUIRED_VIDEO_WATCH_PERCENT}% of this lesson video before marking it complete (${res.watchPercent ?? 0}% watched).`,
                    );
                  } else {
                    setWatchGateAlert(null);
                  }
                }}
              >
                {isCompleted ? (
                  <>
                    <CheckCircle2 size={16} aria-hidden="true" />{' '}
                    {t('student.classroom.completedBtn')}
                  </>
                ) : !canMarkComplete ? (
                  <>
                    <Lock size={15} aria-hidden="true" />{' '}
                    {locale === 'ar'
                      ? `شاهد ${REQUIRED_VIDEO_WATCH_PERCENT}% أولًا (${currentWatchPercent}%)`
                      : `Watch ${REQUIRED_VIDEO_WATCH_PERCENT}% First (${currentWatchPercent}%)`}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} aria-hidden="true" />{' '}
                    {t('student.classroom.markComplete')}
                  </>
                )}
              </Button>

              <div className="classroom-nav-btns">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!prevId}
                  onClick={() => prevId && navigate(`/student/courses/${course.slug}/lessons/${prevId}`)}
                >
                  <PrevArrow size={15} aria-hidden="true" /> {t('student.classroom.prevLesson')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!nextId || !nextUnlocked}
                  onClick={() => nextId && navigate(`/student/courses/${course.slug}/lessons/${nextId}`)}
                >
                  {t('student.classroom.nextLesson')} <NextArrow size={15} aria-hidden="true" />
                </Button>
              </div>
            </div>

            {watchGateAlert ? (
              <div style={{ marginBlockStart: 12 }}>
                <Alert variant="warning" title={watchGateAlert} />
              </div>
            ) : null}

            {requiresVideoWatch ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  marginBlockStart: 12,
                  paddingBlockStart: 12,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Eye
                      size={15}
                      style={{
                        color:
                          currentWatchPercent >= REQUIRED_VIDEO_WATCH_PERCENT
                            ? 'var(--brand-teal)'
                            : 'var(--brand-blue)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="text-caption" style={{ fontWeight: 700 }}>
                      {locale === 'ar'
                        ? `نسبة المشاهدة الفعلية للفيديو: ${currentWatchPercent}% (المطلوب ${REQUIRED_VIDEO_WATCH_PERCENT}% لإتمام الدرس)`
                        : `Verified video watched: ${currentWatchPercent}% (${REQUIRED_VIDEO_WATCH_PERCENT}% required to complete)`}
                    </span>
                  </div>
                  <Badge
                    variant={currentWatchPercent >= REQUIRED_VIDEO_WATCH_PERCENT ? 'success' : 'brand'}
                  >
                    <span className="ltr-inline">
                      {formatDurationClock(effectiveWatchedSeconds)} /{' '}
                      {formatDurationClock(lessonDurationSeconds)}
                    </span>
                  </Badge>
                </div>

                {/* Progress Bar with 90% Milestone Marker */}
                <div
                  role="progressbar"
                  aria-label={
                    locale === 'ar' ? 'نسبة مشاهدة فيديو الدرس الفعلية' : 'Verified lesson video watch progress'
                  }
                  aria-valuenow={currentWatchPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{
                    position: 'relative',
                    height: 8,
                    borderRadius: 999,
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, currentWatchPercent)}%`,
                      height: '100%',
                      borderRadius: 999,
                      background:
                        currentWatchPercent >= REQUIRED_VIDEO_WATCH_PERCENT
                          ? 'var(--brand-teal)'
                          : 'var(--brand-blue)',
                      transition: 'width 250ms ease',
                    }}
                  />
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      insetInlineStart: `${REQUIRED_VIDEO_WATCH_PERCENT}%`,
                      width: 2,
                      background: 'var(--brand-orange)',
                      opacity: 0.85,
                    }}
                  />
                </div>

                <p className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                  {currentWatchPercent >= REQUIRED_VIDEO_WATCH_PERCENT
                    ? locale === 'ar'
                      ? '✓ تم التحقق من مشاهدة 90% فأكثر من الفيديو — يمكنك إتمام الدرس والانتقال للتالي.'
                      : '✓ 90%+ watch requirement verified — you can mark this lesson complete.'
                    : locale === 'ar'
                      ? `يُحتسب وقت التشغيل الفعلي فقط (التقديم السريع لا يُحتسب) · المتبقي لفتح الإتمام: ${Math.max(0, REQUIRED_VIDEO_WATCH_PERCENT - currentWatchPercent)}%.`
                      : `Only genuine watched playback counts (skipping ahead is ignored) · ${Math.max(0, REQUIRED_VIDEO_WATCH_PERCENT - currentWatchPercent)}% remaining to unlock completion.`}
                </p>
              </div>
            ) : null}
          </Card>

          {/* Resources */}
          <Card className="details-stack" style={{ gap: 12 }}>
            <h2 className="text-h3">{t('student.classroom.resourcesTitle')}</h2>
            <ul className="benefit-list">
              {(currentLesson.lessonResources ?? [])
                .filter((res) => !res.isHiddenByAdmin)
                .map((res) => (
                  <li
                    key={res.id}
                    className="benefit-list__item"
                    style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileText size={16} style={{ color: 'var(--brand-teal)' }} aria-hidden="true" />
                      <span>{res.title[locale]}</span>
                      <Badge variant="teal">{res.type.toUpperCase()}</Badge>
                    </div>
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={async () => {
                        const target = res.fileNameOrUrl?.trim();
                        if (target?.startsWith('http://') || target?.startsWith('https://')) {
                          window.open(target, '_blank', 'noopener,noreferrer');
                          return;
                        }
                        if (target?.includes('/')) {
                          const { url } = await getSignedResourceUrl(target, 300);
                          if (url) {
                            window.open(url, '_blank', 'noopener,noreferrer');
                            return;
                          }
                        }
                        setResourceAlert(true);
                      }}
                    >
                      <Download size={14} aria-hidden="true" /> {t('student.classroom.downloadDemo')}
                    </Button>
                  </li>
                ))}
              {course.resources.map((res) => (
                <li
                  key={res.id}
                  className="benefit-list__item"
                  style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FileText size={16} style={{ color: 'var(--brand-blue)' }} aria-hidden="true" />
                    <span>{res.title[locale]}</span>
                    <Badge variant="neutral">{t(`common.resourceTypes.${res.type}`)}</Badge>
                  </div>
                  <Button variant="tertiary" size="sm" onClick={() => setResourceAlert(true)}>
                    <Download size={14} aria-hidden="true" /> {t('student.classroom.downloadDemo')}
                  </Button>
                </li>
              ))}
            </ul>
            {resourceAlert ? (
              <Alert variant="info" title={t('common.demoBadge')}>
                {t('student.classroom.downloadDemoAlert')}
              </Alert>
            ) : null}
          </Card>

          {/* Lesson Notes */}
          <Card className="details-stack" style={{ gap: 12 }}>
            <Textarea
              label={t('student.classroom.notesTitle')}
              placeholder={t('student.classroom.notesPlaceholder')}
              value={draftNote}
              onChange={(event) => {
                setDraftNote(event.target.value);
                setNoteSaved(false);
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  saveLessonNote(course.slug, currentLesson.id, draftNote);
                  setNoteSaved(true);
                }}
              >
                {t('student.classroom.saveNote')}
              </Button>
              {noteSaved ? <Badge variant="success">{t('student.classroom.noteSaved')}</Badge> : null}
            </div>
          </Card>
        </div>

        {/* Curriculum Sidebar */}
        <aside className="details-sidebar">
          <CurriculumSidebar course={course} activeLessonId={currentLesson.id} />
        </aside>
      </div>
    </div>
  );
}
