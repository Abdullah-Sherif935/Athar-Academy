import { CheckCircle2, Megaphone, Save, Send, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Alert, Badge, Button, Card, EmptyState, Input, Textarea } from '../../../components/ui';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { LessonStatusBadge } from '../components/LessonStatusBadge';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function AnnouncementsPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const {
    assignedCourses,
    communities,
    messagingContacts,
    announcements,
    createAnnouncement,
    publishAnnouncement,
    broadcastCourseUpdate,
  } = useInstructorDemo();

  const [courseSlug, setCourseSlug] = useState(assignedCourses[0]?.slug ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [postToCommunity, setPostToCommunity] = useState(true);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!courseSlug && assignedCourses.length > 0) {
      setCourseSlug(assignedCourses[0].slug);
    }
  }, [assignedCourses, courseSlug]);

  const selectedCourse = assignedCourses.find((c) => c.slug === courseSlug);
  const hasCommunityForSelected = Boolean(
    communities.find((cm) => cm.courseSlug === courseSlug && cm.isActive),
  );
  const enrolledCountForSelected = messagingContacts.filter(
    (c) => c.courseSlug === courseSlug,
  ).length;

  const handleSaveDraft = () => {
    if (!courseSlug || !title.trim() || !body.trim()) return;
    setErrorMsg(null);
    createAnnouncement(courseSlug, title, body, 'draft');
    setTitle('');
    setBody('');
    setFeedback(isAr ? 'تم حفظ المسودة بنجاح.' : 'Draft saved.');
  };

  const handleBroadcastNow = async () => {
    if (!courseSlug || !title.trim() || !body.trim()) return;
    setSending(true);
    setErrorMsg(null);
    setFeedback(null);

    const res = await broadcastCourseUpdate(
      courseSlug,
      title,
      body,
      hasCommunityForSelected && postToCommunity,
    );

    setSending(false);
    if (!res.ok) {
      setErrorMsg(
        res.error ||
          (isAr ? 'تعذر إرسال الرسالة الجماعية.' : 'Failed to send course broadcast.'),
      );
      return;
    }

    setTitle('');
    setBody('');
    setFeedback(
      isAr
        ? `تم إرسال الرسالة الجماعية بنجاح إلى ${res.recipientsCount} طالب مشارك في الدورة (وصلت لكل طالب على حدة في رسائله الخاصة + إشعار فوري)${res.postedToCommunity ? ' وتم تثبيت نسخة في مجتمع الدورة' : ''}.`
        : `Broadcast delivered individually to ${res.recipientsCount} enrolled student(s) via private messages & notifications${res.postedToCommunity ? ' and pinned in the course community' : ''}.`,
    );
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={isAr ? 'الإعلانات والرسائل الجماعية للدورات' : 'Course Broadcasts & Announcements'}
        subtitle={
          isAr
            ? 'أرسل تحديثاً واحداً لجميع طلاب أي دورة دفعة واحدة ليصل لكل طالب على حدة في محادثته الخاصة وإشعاراته.'
            : 'Send one course update to all active enrolled students at once — delivered individually to each student’s private inbox.'
        }
        breadcrumbs={[
          { label: t('instructor.nav.dashboard'), to: '/instructor' },
          { label: t('instructor.nav.announcements') },
        ]}
      />

      {feedback ? (
        <Alert variant="success" title={isAr ? 'تم الإرسال بنجاح' : 'Broadcast Sent'}>
          {feedback}
        </Alert>
      ) : null}

      {errorMsg ? <Alert variant="error" title={errorMsg} /> : null}

      {assignedCourses.length === 0 ? (
        <EmptyState
          icon={<Megaphone size={24} />}
          title={isAr ? 'لا توجد دورات مسندة بعد' : 'No Assigned Courses Yet'}
          description={
            isAr
              ? 'بعد إنشاء دورة أو إسنادها إليك يمكنك إرسال رسائل جماعية لجميع طلابها من هنا.'
              : 'Once a course is assigned to you, you can broadcast updates to enrolled students here.'
          }
        />
      ) : (
        <div className="details-layout">
          <Card className="details-stack" style={{ gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <h2 className="text-h3">
                {isAr ? 'إرسال رسالة جماعية لطلاب الدورة' : 'Send Course Broadcast Message'}
              </h2>
              <Badge variant={enrolledCountForSelected > 0 ? 'teal' : 'neutral'}>
                <Users size={13} aria-hidden="true" />{' '}
                {isAr
                  ? `${enrolledCountForSelected} طالب مشارك نشط`
                  : `${enrolledCountForSelected} active student(s)`}
              </Badge>
            </div>

            <div className="ui-field">
              <label htmlFor="ann-course-select" className="ui-field__label">
                {t('instructor.announcements.selectCourse')}
              </label>
              <select
                id="ann-course-select"
                className="filter-select"
                value={courseSlug}
                onChange={(e) => setCourseSlug(e.target.value)}
              >
                {assignedCourses.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.title[locale]}
                  </option>
                ))}
              </select>
            </div>

            <Input
              label={t('instructor.announcements.titleLabel')}
              placeholder={
                isAr
                  ? 'مثال: تم إضافة درس جديد وملف تمارين للوحدة الثانية'
                  : 'e.g. New Lesson & Practice PDF Added to Module 2'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              label={t('instructor.announcements.bodyLabel')}
              rows={4}
              placeholder={
                isAr
                  ? 'اكتب تفاصيل التحديث الذي سيصل لكل طالب مشارك في الدورة بشكل فردي...'
                  : 'Write the course update that will be delivered individually to every enrolled student...'
              }
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />

            {hasCommunityForSelected ? (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                }}
              >
                <input
                  type="checkbox"
                  checked={postToCommunity}
                  onChange={(e) => setPostToCommunity(e.target.checked)}
                />
                <span>
                  {isAr
                    ? 'تثبيت نسخة أيضاً كإعلان داخل مجتمع الدورة'
                    : 'Also pin a copy as an announcement inside the course community'}
                </span>
              </label>
            ) : null}

            <Alert
              variant="info"
              title={isAr ? 'كيف تصل الرسالة الجماعية للطلاب؟' : 'How Broadcast Delivery Works'}
            >
              {isAr
                ? 'تصل هذه الرسالة تلقائياً لكل طالب مشترك في الدورة على حدة داخل صندوق «الرسائل» الخاص به مع إشعار فوري، ويمكن لكل طالب الرد عليك بشكل خاص.'
                : 'Each active enrolled student receives this update individually in their private Messages inbox with a notification, and can reply privately 1-on-1.'}
            </Alert>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={sending || !title.trim() || !body.trim()}
                onClick={handleSaveDraft}
              >
                <Save size={15} aria-hidden="true" /> {t('instructor.announcements.saveDraftBtn')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={sending || !courseSlug || !title.trim() || !body.trim()}
                onClick={() => void handleBroadcastNow()}
              >
                <Send size={15} aria-hidden="true" />{' '}
                {sending
                  ? isAr
                    ? 'جارٍ الإرسال للطلاب...'
                    : 'Sending Broadcast...'
                  : isAr
                    ? 'إرسال جماعي لجميع طلاب الدورة'
                    : 'Broadcast to All Course Students'}
              </Button>
            </div>
          </Card>

          <aside className="details-sidebar">
            <Card className="details-stack" style={{ gap: 10 }}>
              <h2 className="text-h3">{t('instructor.announcements.previewTitle')}</h2>
              {selectedCourse ? <Badge variant="brand">{selectedCourse.title[locale]}</Badge> : null}
              <div className="text-body" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                📢 {title || t('instructor.community.annTitlePlaceholder')}
              </div>
              <p className="text-small" style={{ whiteSpace: 'pre-line' }}>
                {body || t('instructor.community.annBodyPlaceholder')}
              </p>
            </Card>
          </aside>
        </div>
      )}

      {/* Broadcast & Announcement History */}
      <Card className="details-stack" style={{ gap: 14 }}>
        <h2 className="text-h3">{t('instructor.announcements.historyTitle')}</h2>
        {announcements.length === 0 ? (
          <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
            {isAr
              ? 'لم ترسل أي رسائل جماعية أو إعلانات بعد.'
              : 'No course broadcasts or announcements sent yet.'}
          </p>
        ) : (
          announcements.map((ann) => {
            const c = assignedCourses.find((item) => item.slug === ann.courseSlug);
            return (
              <div
                key={ann.id}
                style={{
                  padding: 14,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  background: 'var(--surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                  <div className="section-header__meta">
                    <LessonStatusBadge status={ann.status} />
                    {c ? <Badge variant="brand">{c.title[locale]}</Badge> : null}
                    {ann.status === 'published' && typeof ann.recipientsCount === 'number' ? (
                      <Badge variant="success">
                        <CheckCircle2 size={12} aria-hidden="true" />{' '}
                        {isAr
                          ? `وصلت إلى ${ann.recipientsCount} طالب`
                          : `Delivered to ${ann.recipientsCount} student(s)`}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                    {ann.createdAt[locale]}
                  </span>
                </div>
                <div className="text-body" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {ann.title[locale]}
                </div>
                <p className="text-small" style={{ whiteSpace: 'pre-line' }}>
                  {ann.body[locale]}
                </p>
                {ann.status === 'draft' ? (
                  <div>
                    <Button variant="primary" size="sm" onClick={() => publishAnnouncement(ann.id)}>
                      {t('instructor.announcements.publishNow')}
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </Card>
    </div>
  );
}
