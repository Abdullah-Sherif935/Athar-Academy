import {
  CheckCircle2,
  EyeOff,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  VideoOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { ContentProtectionSummaryCard } from '../../../components/shared/ContentProtectionSummaryCard';
import { YouTubeVideoPreview } from '../../../components/shared/YouTubeVideoPreview';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Select,
  Textarea,
} from '../../../components/ui';
import {
  adminModerateContent,
  fetchContentModerationEvents,
  type AdminModerationAction,
  type ContentModerationEventRecord,
  type ContentModerationStatus,
} from '../../../services/contentModerationService';
import { isValidYouTubeVideoId } from '../../../utils/youtube';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';

const STATUS_BADGE_MAP: Record<
  ContentModerationStatus,
  { variant: 'brand' | 'success' | 'error' | 'warning' | 'teal' | 'neutral'; ar: string; en: string }
> = {
  published_awaiting_review: {
    variant: 'brand',
    ar: 'منشور — بانتظار المراجعة',
    en: 'Published — Awaiting Review',
  },
  reviewed_no_action: {
    variant: 'success',
    ar: 'تمت المراجعة — لا إجراء مطلوب',
    en: 'Reviewed — No Action Required',
  },
  hidden_by_admin: {
    variant: 'error',
    ar: 'مخفي بواسطة الإدارة',
    en: 'Hidden by Admin',
  },
  correction_requested: {
    variant: 'warning',
    ar: 'مطلوب تعديل من المدرب',
    en: 'Correction Requested',
  },
  correction_submitted: {
    variant: 'teal',
    ar: 'تم إرسال تصحيح المدرب',
    en: 'Correction Submitted',
  },
  restored_by_admin: {
    variant: 'success',
    ar: 'تمت الاستعادة بواسطة الإدارة',
    en: 'Restored by Admin',
  },
};

export function AdminModerationPage() {
  const { locale } = useI18n();
  const isAr = locale === 'ar';
  const { refreshLiveCatalog } = usePlatformDemo();

  const [events, setEvents] = useState<ContentModerationEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Filters
  const [courseFilter, setCourseFilter] = useState('all');
  const [instructorFilter, setInstructorFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ContentModerationStatus>('all');

  // Moderation Action Modal
  const [modalAction, setModalAction] = useState<{
    action: AdminModerationAction;
    event: ContentModerationEventRecord;
  } | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    const res = await fetchContentModerationEvents();
    if (res.error) {
      setError(res.error);
    } else {
      setError(null);
      setEvents(res.events);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const uniqueCourses = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    events.forEach((e) => {
      if (!map.has(e.courseId)) {
        map.set(e.courseId, {
          id: e.courseId,
          label: `${e.courseCode} — ${isAr ? e.courseTitleAr : e.courseTitleEn}`,
        });
      }
    });
    return Array.from(map.values());
  }, [events, isAr]);

  const uniqueInstructors = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    events.forEach((e) => {
      if (!map.has(e.actorId)) {
        map.set(e.actorId, {
          id: e.actorId,
          label: isAr ? e.actorNameAr : e.actorNameEn,
        });
      }
    });
    return Array.from(map.values());
  }, [events, isAr]);

  const uniqueActions = useMemo(() => {
    return Array.from(new Set(events.map((e) => e.actionType)));
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (courseFilter !== 'all' && e.courseId !== courseFilter) return false;
      if (instructorFilter !== 'all' && e.actorId !== instructorFilter) return false;
      if (actionFilter !== 'all' && e.actionType !== actionFilter) return false;
      if (statusFilter !== 'all' && e.moderationStatus !== statusFilter) return false;
      return true;
    });
  }, [actionFilter, courseFilter, events, instructorFilter, statusFilter]);

  const handleConfirmAction = async () => {
    if (!modalAction) return;
    if (modalAction.action !== 'mark_reviewed' && !reason.trim()) return;
    setSubmitting(true);
    setToast(null);
    const res = await adminModerateContent({
      action: modalAction.action,
      courseId: modalAction.event.courseId,
      lessonId: modalAction.event.lessonId,
      resourceId: modalAction.event.resourceId,
      eventId: modalAction.event.id,
      reason: reason.trim() || 'Reviewed — no action required',
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Moderation action failed.');
      return;
    }
    setModalAction(null);
    setReason('');
    setToast(
      isAr
        ? 'تم تنفيذ إجراء الإشراف وتسجيله في سجل التدقيق وإشعار المدرب.'
        : 'Moderation action applied, recorded in the audit trail, and instructor notified.',
    );
    await Promise.all([loadEvents(), refreshLiveCatalog()]);
  };

  const renderVal = (obj: Record<string, unknown> | null, key: string): string => {
    if (!obj || obj[key] === undefined || obj[key] === null || obj[key] === '') return '—';
    return String(obj[key]);
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={isAr ? 'مركز مراقبة المحتوى المنشور' : 'Content Moderation Center'}
        subtitle={
          isAr
            ? 'راجع تعديلات المدربين المنشورة فورًا، قارن القيم السابقة والجديدة، وأخفِ أو استعد أي فيديو أو درس أو مرفق عند الحاجة.'
            : 'Review instructor content changes published live, compare previous vs. current values, and hide or restore any video, lesson, or resource.'
        }
        breadcrumbs={[
          { label: isAr ? 'لوحة الإدارة' : 'Admin Overview', to: '/admin' },
          { label: isAr ? 'مراقبة المحتوى' : 'Content Moderation' },
        ]}
        action={
          <Button size="sm" variant="secondary" onClick={() => void loadEvents()}>
            <RefreshCw size={14} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
          </Button>
        }
      />

      {error ? <Alert variant="error" title={error} /> : null}
      {toast ? <Alert variant="success" title={toast} /> : null}

      <Card>
        <div className="admin-filter-bar" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ flex: '1 1 200px' }}>
            <Select
              aria-label={isAr ? 'تصفية حسب الدورة' : 'Filter by course'}
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            >
              <option value="all">{isAr ? 'جميع الدورات' : 'All Courses'}</option>
              {uniqueCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <Select
              aria-label={isAr ? 'تصفية حسب المدرب' : 'Filter by actor'}
              value={instructorFilter}
              onChange={(e) => setInstructorFilter(e.target.value)}
            >
              <option value="all">{isAr ? 'جميع المدربين والمشرفين' : 'All Actors'}</option>
              {uniqueInstructors.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </Select>
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <Select
              aria-label={isAr ? 'نوع الإجراء' : 'Filter by action type'}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            >
              <option value="all">{isAr ? 'جميع الإجراءات' : 'All Actions'}</option>
              {uniqueActions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </div>
          <div style={{ flex: '1 1 200px' }}>
            <Select
              aria-label={isAr ? 'حالة المراجعة' : 'Filter by status'}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ContentModerationStatus)}
            >
              <option value="all">{isAr ? 'جميع الحالات' : 'All Moderation Statuses'}</option>
              {(Object.keys(STATUS_BADGE_MAP) as ContentModerationStatus[]).map((st) => (
                <option key={st} value={st}>
                  {isAr ? STATUS_BADGE_MAP[st].ar : STATUS_BADGE_MAP[st].en}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {loading ? (
        <Card>
          <p className="text-small">{isAr ? 'جارٍ تحميل سجل تعديلات المحتوى...' : 'Loading content changes...'}</p>
        </Card>
      ) : filteredEvents.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert size={24} />}
          title={isAr ? 'لا توجد تعديلات محتوى مسجلة بعد' : 'No content changes recorded yet'}
          description={
            isAr
              ? 'ستظهر هنا فورًا جميع التعديلات التي يجريها المدربون على الدورات المنشورة.'
              : 'All published course edits by instructors will appear here immediately for review.'
          }
        />
      ) : (
        <div className="details-stack" style={{ gap: 14 }}>
          {filteredEvents.map((ev) => {
            const stInfo = STATUS_BADGE_MAP[ev.moderationStatus] ?? STATUS_BADGE_MAP.published_awaiting_review;
            const prevVideo =
              renderVal(ev.previousValue, 'video_url') !== '—'
                ? renderVal(ev.previousValue, 'video_url')
                : renderVal(ev.previousValue, 'video_source_id');
            const newVideo =
              renderVal(ev.newValue, 'video_url') !== '—'
                ? renderVal(ev.newValue, 'video_url')
                : renderVal(ev.newValue, 'video_source_id');
            const isCurrentlyHidden =
              ev.lessonIsHidden ||
              ev.lessonIsVideoHidden ||
              ev.lessonModerationStatus === 'correction_submitted';

            return (
              <Card key={ev.id} className="details-stack" style={{ gap: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Badge variant="brand">
                      <bdi className="ltr-inline">{ev.courseCode}</bdi>
                    </Badge>
                    <Badge variant={stInfo.variant}>{isAr ? stInfo.ar : stInfo.en}</Badge>
                    <Badge variant="neutral">{ev.actionType}</Badge>
                    {ev.lessonIsHidden ? (
                      <Badge variant="error">{isAr ? 'الدرس مخفي' : 'Lesson Hidden'}</Badge>
                    ) : null}
                    {ev.lessonIsVideoHidden ? (
                      <Badge variant="warning">{isAr ? 'الفيديو مخفي' : 'Video Hidden'}</Badge>
                    ) : null}
                  </div>
                  <span className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                    {new Date(ev.createdAt).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
                  </span>
                </div>

                <div>
                  <div className="text-h3" style={{ fontSize: '1.05rem' }}>
                    {isAr ? ev.courseTitleAr : ev.courseTitleEn}
                    {ev.lessonTitleEn || ev.lessonTitleAr
                      ? ` — ${isAr ? (ev.lessonTitleAr ?? ev.lessonTitleEn) : (ev.lessonTitleEn ?? ev.lessonTitleAr)}`
                      : ''}
                  </div>
                  <div className="text-caption" style={{ color: 'var(--text-secondary)', marginBlockStart: 4 }}>
                    {isAr ? 'بواسطة:' : 'By:'} {isAr ? ev.actorNameAr : ev.actorNameEn} ({ev.actorRole})
                    {ev.courseSlug ? (
                      <>
                        {' · '}
                        <Link to={`/admin/courses/${ev.courseSlug}`} style={{ textDecoration: 'underline' }}>
                          {isAr ? 'فتح صفحة الدورة' : 'Open Course Details'}
                        </Link>
                      </>
                    ) : null}
                  </div>
                </div>

                {(prevVideo !== '—' || newVideo !== '—') ? (
                  <div className="grid-2" style={{ gap: 10 }}>
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="text-caption" style={{ fontWeight: 700 }}>
                        {isAr ? 'رابط الفيديو السابق' : 'Previous Video URL / ID'}
                      </div>
                      <div className="text-small" style={{ wordBreak: 'break-all', marginBlockStart: 4 }}>
                        <bdi className="ltr-inline">{prevVideo}</bdi>
                      </div>
                    </div>
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="text-caption" style={{ fontWeight: 700 }}>
                        {isAr ? 'رابط الفيديو الجديد' : 'New Video URL / ID'}
                      </div>
                      <div className="text-small" style={{ wordBreak: 'break-all', marginBlockStart: 4 }}>
                        <bdi className="ltr-inline">{newVideo}</bdi>
                      </div>
                    </div>
                  </div>
                ) : null}

                {ev.moderationReason ? (
                  <Alert variant="warning" title={isAr ? 'سبب الإجراء الإداري' : 'Moderation Reason'}>
                    {ev.moderationReason}
                  </Alert>
                ) : null}

                {ev.lessonCurrentVideoSourceId && isValidYouTubeVideoId(ev.lessonCurrentVideoSourceId) ? (
                  <div style={{ maxWidth: 460 }}>
                    <YouTubeVideoPreview
                      videoId={ev.lessonCurrentVideoSourceId}
                      title={ev.lessonTitleEn ?? 'Lesson Video'}
                    />
                  </div>
                ) : null}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {ev.moderationStatus === 'published_awaiting_review' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setReason('');
                        setModalAction({ action: 'mark_reviewed', event: ev });
                      }}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />{' '}
                      {isAr ? 'تمت المراجعة' : 'Mark Reviewed'}
                    </Button>
                  ) : null}

                  {ev.lessonId && !ev.lessonIsVideoHidden ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setReason('');
                        setModalAction({ action: 'hide_video', event: ev });
                      }}
                    >
                      <VideoOff size={14} aria-hidden="true" />{' '}
                      {isAr ? 'إخفاء الفيديو' : 'Hide Video'}
                    </Button>
                  ) : null}

                  {ev.lessonId && !ev.lessonIsHidden ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setReason('');
                        setModalAction({ action: 'hide_lesson', event: ev });
                      }}
                    >
                      <EyeOff size={14} aria-hidden="true" />{' '}
                      {isAr ? 'إخفاء الدرس' : 'Hide Lesson'}
                    </Button>
                  ) : null}

                  {ev.lessonId ? (
                    <Button
                      size="sm"
                      variant="tertiary"
                      onClick={() => {
                        setReason('');
                        setModalAction({ action: 'request_correction', event: ev });
                      }}
                    >
                      <ShieldAlert size={14} aria-hidden="true" />{' '}
                      {isAr ? 'طلب تصحيح من المدرب' : 'Request Correction'}
                    </Button>
                  ) : null}

                  {ev.lessonId && isCurrentlyHidden ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setReason('');
                        setModalAction({ action: 'restore_content', event: ev });
                      }}
                    >
                      <RotateCcw size={14} aria-hidden="true" />{' '}
                      {isAr ? 'استعادة ونشر المحتوى' : 'Restore Content'}
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ContentProtectionSummaryCard />

      <Modal
        isOpen={Boolean(modalAction)}
        onClose={() => setModalAction(null)}
        title={
          modalAction
            ? isAr
              ? `تأكيد الإجراء الإداري: ${modalAction.action}`
              : `Confirm Moderation Action: ${modalAction.action}`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalAction(null)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              variant={modalAction?.action === 'restore_content' || modalAction?.action === 'mark_reviewed' ? 'primary' : 'destructive'}
              disabled={
                submitting ||
                (modalAction?.action !== 'mark_reviewed' && !reason.trim())
              }
              onClick={() => void handleConfirmAction()}
            >
              {submitting ? '...' : isAr ? 'تأكيد التنفيذ' : 'Confirm Action'}
            </Button>
          </>
        }
      >
        <div className="details-stack" style={{ gap: 12 }}>
          <Textarea
            label={
              modalAction?.action === 'mark_reviewed'
                ? isAr
                  ? 'ملاحظة المراجعة (اختياري)'
                  : 'Review Note (Optional)'
                : isAr
                  ? 'سبب الإجراء الإداري (إلزامي)'
                  : 'Mandatory Moderation Reason'
            }
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب سببًا واضحًا سيُحفظ في سجل التدقيق ويصل إلى المدرب...'
                : 'Enter a clear reason (logged in the audit trail and sent to the instructor)...'
            }
          />
        </div>
      </Modal>
    </div>
  );
}
