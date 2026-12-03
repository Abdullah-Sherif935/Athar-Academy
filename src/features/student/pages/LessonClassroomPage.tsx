import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FolderSearch,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { Alert, Badge, Button, Card, EmptyState, Textarea } from '../../../components/ui';
import { getSignedResourceUrl } from '../../../services/lmsService';
import { AtharVideoPlayer } from '../components/AtharVideoPlayer';
import { CurriculumSidebar } from '../components/CurriculumSidebar';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function LessonClassroomPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const navigate = useNavigate();
  const { t, locale, dir } = useI18n();
  const { courses, isHydratingLiveData } = usePlatformDemo();
  const {
    enrolledCourses,
    isLessonUnlocked,
    toggleLessonComplete,
    lessonNotes,
    saveLessonNote,
    playbackPositions,
    savePlaybackPosition,
  } = useStudentDemo();

  const course = courses.find((c) => c.slug === courseId);
  const record = enrolledCourses.find((e) => e.courseSlug === courseId);
  const noteKey = `${courseId}:${lessonId}`;
  const [draftNote, setDraftNote] = useState(lessonNotes[noteKey] ?? '');
  const [noteSaved, setNoteSaved] = useState(false);
  const [resourceAlert, setResourceAlert] = useState(false);
  const savedSeconds = playbackPositions[noteKey] ?? 0;
  const [positionInput, setPositionInput] = useState<string>(String(savedSeconds));
  const [positionSaved, setPositionSaved] = useState(false);

  useEffect(() => {
    setDraftNote(lessonNotes[noteKey] ?? '');
    setNoteSaved(false);
    setResourceAlert(false);
  }, [noteKey, lessonNotes]);

  useEffect(() => {
    setPositionInput(String(playbackPositions[noteKey] ?? 0));
    setPositionSaved(false);
  }, [noteKey, playbackPositions]);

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
              initialSeconds={savedSeconds}
              hasNextLesson={Boolean(nextId && nextUnlocked)}
              onNextLesson={() => {
                if (nextId && nextUnlocked) {
                  navigate(`/student/courses/${course.slug}/lessons/${nextId}`);
                }
              }}
              onPlaybackTimeChange={(sec) => {
                setPositionInput(String(sec));
              }}
              onSavePosition={(sec) => {
                savePlaybackPosition(course.slug, currentLesson.id, sec);
                setPositionInput(String(sec));
                setPositionSaved(true);
              }}
            />
          )}

          {/* Action Bar */}
          <Card>
            <div className="classroom-action-row">
              <Button
                variant={isCompleted ? 'secondary' : 'primary'}
                size="md"
                disabled={!unlocked}
                onClick={() => toggleLessonComplete(course.slug, currentLesson.id)}
              >
                <CheckCircle2 size={16} aria-hidden="true" />{' '}
                {isCompleted ? t('student.classroom.completedBtn') : t('student.classroom.markComplete')}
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

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBlockStart: 12,
                paddingBlockStart: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Clock size={15} style={{ color: 'var(--brand-teal)' }} aria-hidden="true" />
                <span className="text-caption" style={{ fontWeight: 600 }}>
                  {locale === 'ar' ? 'موضع المشاهدة المحفوظ (بالثواني):' : 'Saved playback position (sec):'}
                </span>
                <input
                  type="number"
                  min={0}
                  step={15}
                  value={positionInput}
                  disabled={!unlocked}
                  onChange={(e) => {
                    setPositionInput(e.target.value);
                    setPositionSaved(false);
                  }}
                  aria-label={locale === 'ar' ? 'موضع المشاهدة بالثواني' : 'Playback position in seconds'}
                  className="ui-input"
                  style={{ width: 92, padding: '4px 8px', height: 32 }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!unlocked}
                  onClick={() => {
                    const sec = Number(positionInput) || 0;
                    savePlaybackPosition(course.slug, currentLesson.id, sec);
                    setPositionSaved(true);
                  }}
                >
                  <BookmarkCheck size={14} aria-hidden="true" />{' '}
                  {locale === 'ar' ? 'حفظ الموضع' : 'Save Position'}
                </Button>
                {positionSaved || savedSeconds > 0 ? (
                  <Badge variant="teal">
                    {Math.floor((Number(positionInput) || savedSeconds) / 60)}:
                    {String((Number(positionInput) || savedSeconds) % 60).padStart(2, '0')}
                  </Badge>
                ) : null}
              </div>
              <p className="text-caption">{t('student.classroom.demoProgressNote')}</p>
            </div>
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
