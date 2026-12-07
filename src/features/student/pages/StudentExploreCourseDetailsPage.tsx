import {
  CheckCircle2,
  FolderSearch,
  Lock,
  Play,
  PlayCircle,
  Target,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { CourseReviewsSection, DisciplineIcon } from '../../../components/shared';
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Textarea } from '../../../components/ui';
import { validatePromoCode, type PromoValidationResult } from '../../../services/promoCodeService';
import { formatDurationClock, getLessonDurationSeconds } from '../../../utils/videoDuration';
import { EnrollmentStatusBadge } from '../components/EnrollmentStatusBadge';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function StudentExploreCourseDetailsPage() {
  const { courseId = '' } = useParams();
  const { t, locale } = useI18n();
  const { courses, disciplines, instructors: allInstructors, getCourseDbId } = usePlatformDemo();
  const { getCourseAvailability, getLatestRequestForCourse, requestEnrollment } = useStudentDemo();
  const isAr = locale === 'ar';

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [studentMessage, setStudentMessage] = useState('');
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoValidating, setPromoValidating] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);

  const course = courses.find((c) => c.slug === courseId && c.status === 'published');

  if (!course) {
    return (
      <EmptyState
        icon={<FolderSearch size={24} />}
        title={t('courseDetails.notFoundTitle')}
        description={t('courseDetails.notFoundDescription')}
        action={
          <Link to="/student/explore-courses" className="ui-btn ui-btn--primary ui-btn--md">
            {t('student.explore.title')}
          </Link>
        }
      />
    );
  }

  const discipline = disciplines.find((d) => d.slug === course.disciplineSlug);
  const instructors = allInstructors.filter((i) => course.instructorSlugs.includes(i.slug));
  const related = courses
    .filter(
      (c) =>
        c.status === 'published' &&
        c.slug !== course.slug &&
        c.disciplineSlug === course.disciplineSlug,
    )
    .slice(0, 2);
  const availability = getCourseAvailability(course.slug);
  const latestRequest = getLatestRequestForCourse(course.slug);

  const isPaidCourse = !course.pricing.isFree && course.pricing.priceAmount > 0;

  const resetModalState = () => {
    setConfirmOpen(false);
    setStudentMessage('');
    setPromoInput('');
    setAppliedPromo(null);
    setPromoError(null);
    setPromoValidating(false);
  };

  const handleApplyPromo = async () => {
    const trimmed = promoInput.trim().toUpperCase();
    if (!trimmed) {
      setPromoError(isAr ? 'يرجى إدخال البرومو كود أولاً.' : 'Please enter a promo code first.');
      return;
    }

    const dbCourseId = getCourseDbId(course.slug);
    if (!dbCourseId) {
      setPromoError(
        isAr
          ? 'تعذر التحقق من الكود لهذه الدورة حالياً. يرجى تحديث الصفحة والمحاولة مجدداً.'
          : 'Unable to validate promo code for this course right now. Please refresh and try again.',
      );
      return;
    }

    setPromoValidating(true);
    setPromoError(null);
    const { result, error } = await validatePromoCode(trimmed, dbCourseId);
    setPromoValidating(false);

    if (error || !result) {
      setAppliedPromo(null);
      setPromoError(
        error ?? (isAr ? 'تعذر التحقق من البرومو كود.' : 'Failed to validate promo code.'),
      );
      return;
    }

    if (!result.valid) {
      setAppliedPromo(null);
      setPromoError(
        (isAr ? result.messageAr : result.messageEn) ||
          (isAr ? 'البرومو كود غير صالح.' : 'Invalid promo code.'),
      );
      return;
    }

    setAppliedPromo(result);
    setPromoInput(result.code ?? trimmed);
    setPromoError(null);
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoInput('');
    setPromoError(null);
  };

  const handleConfirmRequest = () => {
    const res = requestEnrollment(course.slug, studentMessage, appliedPromo?.code ?? undefined);
    resetModalState();
    if (res.ok) {
      setJustSubmitted(true);
    }
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={course.title[locale]}
        subtitle={course.fullDescription[locale]}
        breadcrumbs={[
          { label: t('student.nav.dashboard'), to: '/student' },
          { label: t('student.explore.title'), to: '/student/explore-courses' },
          { label: course.title[locale] },
        ]}
        action={<EnrollmentStatusBadge status={availability} />}
      />

      {justSubmitted ? (
        <Alert variant="success" title={t('student.explore.requestSuccessTitle')}>
          {t('student.explore.requestSuccessBody')}
        </Alert>
      ) : null}

      <div className="details-layout">
        <div className="details-stack">
          {/* What You Will Learn */}
          <Card>
            <h2 className="text-h3" style={{ marginBlockEnd: 12 }}>
              {t('courseDetails.whatYouLearnTitle')}
            </h2>
            <ul className="benefit-list">
              {course.whatYouWillLearn.map((item, idx) => (
                <li key={idx} className="benefit-list__item">
                  <CheckCircle2 size={17} className="benefit-list__icon" aria-hidden="true" />
                  <span>{item[locale]}</span>
                </li>
              ))}
            </ul>
          </Card>

          {/* Objectives */}
          <Card>
            <h2 className="text-h3" style={{ marginBlockEnd: 12 }}>
              {t('courseDetails.objectivesTitle')}
            </h2>
            <ul className="benefit-list">
              {course.objectives.map((item, idx) => (
                <li key={idx} className="benefit-list__item">
                  <Target size={17} className="benefit-list__icon" aria-hidden="true" />
                  <span>{item[locale]}</span>
                </li>
              ))}
            </ul>
          </Card>

          {/* Curriculum Preview */}
          <div className="details-stack" style={{ gap: 12 }}>
            <h2 className="text-h3">{t('courseDetails.curriculumTitle')}</h2>
            {course.modules.map((mod) => {
              const publishedLessons = mod.lessons.filter((l) => l.status === 'published');
              if (publishedLessons.length === 0) return null;
              return (
              <div key={mod.id} className="curriculum-module">
                <div className="curriculum-module__head">
                  <span>{mod.title[locale]}</span>
                  <Badge variant="neutral">
                    {t('common.lessonsCount', { count: publishedLessons.length })}
                  </Badge>
                </div>
                <ul className="curriculum-lessons">
                  {publishedLessons.map((lesson) => (
                    <li key={lesson.id} className="curriculum-lesson">
                      <div className="curriculum-lesson__left">
                        {availability === 'enrolled' || lesson.isPreview ? (
                          <PlayCircle size={17} style={{ color: 'var(--brand-blue)' }} aria-hidden="true" />
                        ) : (
                          <Lock size={15} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
                        )}
                        <span>{lesson.title[locale]}</span>
                      </div>
                      <span className="text-caption ltr-inline" style={{ color: 'var(--text-secondary)' }}>
                        {formatDurationClock(getLessonDurationSeconds(lesson))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              );
            })}
          </div>

          {/* Requirements & Audience */}
          <div className="grid-2">
            <Card>
              <h2 className="text-h3" style={{ marginBlockEnd: 10 }}>
                {t('courseDetails.requirementsTitle')}
              </h2>
              <ul className="benefit-list">
                {course.requirements.map((req, idx) => (
                  <li key={idx} className="benefit-list__item">
                    <CheckCircle2 size={15} className="benefit-list__icon" aria-hidden="true" />
                    <span>{req[locale]}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <h2 className="text-h3" style={{ marginBlockEnd: 10 }}>
                {t('courseDetails.audienceTitle')}
              </h2>
              <ul className="benefit-list">
                {course.targetAudience.map((aud, idx) => (
                  <li key={idx} className="benefit-list__item">
                    <Users size={15} className="benefit-list__icon" aria-hidden="true" />
                    <span>{aud[locale]}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {/* Course & Instructor Reviews */}
          <CourseReviewsSection
            courseId={getCourseDbId(course.slug)}
            instructorName={instructors.map((i) => i.name[locale]).join(' · ') || undefined}
            locale={locale}
          />
        </div>

        {/* Enrollment Action Sidebar */}
        <aside className="details-sidebar">
          <Card className="details-stack" style={{ gap: 16 }}>
            <div className={`public-course-card__visual accent-surface--${course.accent}`}>
              <div className={`public-course-card__emblem accent-badge--${course.accent}`}>
                <DisciplineIcon name={discipline?.iconName ?? 'code'} size={30} />
              </div>
            </div>

            <div className="meta-kv-list">
              <div className="meta-kv-row">
                <span>{t('courseDetails.courseCode')}</span>
                <span>
                  <bdi className="ltr-inline">{course.code}</bdi>
                </span>
              </div>
              <div className="meta-kv-row">
                <span>{t('courseDetails.level')}</span>
                <span>{t(`common.levels.${course.level}`)}</span>
              </div>
              <div className="meta-kv-row">
                <span>{t('courseDetails.duration')}</span>
                <span>{course.duration[locale]}</span>
              </div>
              <div className="meta-kv-row">
                <span>{t('student.explore.instructorFilter')}</span>
                <span>{instructors.map((i) => i.name[locale]).join(' · ')}</span>
              </div>
              <div className="meta-kv-row">
                <span>{t('admin.enrollmentOversight.priceColumn')}</span>
                <strong>
                  {course.pricing.isFree
                    ? t('admin.paymentStatuses.not_required')
                    : `${course.pricing.priceAmount.toLocaleString()} ${course.pricing.currency}`}
                </strong>
              </div>
            </div>

            {availability === 'enrolled' ? (
              <Link
                to={`/student/courses/${course.slug}`}
                className="ui-btn ui-btn--primary ui-btn--lg"
              >
                <Play size={16} aria-hidden="true" /> {t('student.explore.actions.openCourse')}
              </Link>
            ) : availability === 'suspended' ? (
              <Alert variant="error" title={t('admin.statuses.suspended')}>
                {latestRequest?.reviewNote?.[locale] ?? t('admin.statuses.suspended')}
              </Alert>
            ) : availability === 'pending' || availability === 'awaiting_payment' ? (
              <>
                <Alert
                  variant={availability === 'awaiting_payment' ? 'info' : 'warning'}
                  title={
                    availability === 'awaiting_payment'
                      ? t('admin.statuses.awaiting_payment')
                      : t('student.explore.pendingBannerTitle')
                  }
                >
                  {availability === 'awaiting_payment'
                    ? course.pricing.paymentInstructions[locale]
                    : t('student.explore.pendingBannerBody', {
                        date: latestRequest?.requestedAt[locale] ?? '',
                      })}
                </Alert>
                <Link
                  to="/student/enrollment-requests"
                  className="ui-btn ui-btn--secondary ui-btn--md"
                >
                  {t('student.explore.actions.viewStatus')}
                </Link>
              </>
            ) : (
              <>
                {availability === 'rejected' ? (
                  <Alert variant="error" title={t('student.explore.rejectedBannerTitle')}>
                    {latestRequest?.reviewNote?.[locale] ?? t('student.explore.rejectedBannerBody')}
                  </Alert>
                ) : null}
                <Button variant="primary" size="lg" onClick={() => setConfirmOpen(true)}>
                  {t('student.explore.actions.requestEnrollment')}
                </Button>
              </>
            )}
          </Card>

          {related.length > 0 ? (
            <Card className="details-stack" style={{ gap: 10 }}>
              <h2 className="text-h3">{t('student.explore.relatedTitle')}</h2>
              {related.map((rel) => (
                <Link
                  key={rel.slug}
                  to={`/student/explore-courses/${rel.slug}`}
                  className="lesson-item"
                  style={{ border: '1px solid var(--border)', background: 'var(--surface-subtle)' }}
                >
                  <span className="text-small" style={{ fontWeight: 600 }}>
                    {rel.title[locale]}
                  </span>
                </Link>
              ))}
            </Card>
          ) : null}
        </aside>
      </div>

      <Modal
        isOpen={confirmOpen}
        onClose={resetModalState}
        title={t('student.explore.confirmModal.title')}
        footer={
          <>
            <Button variant="secondary" onClick={resetModalState}>
              {t('student.explore.confirmModal.cancelBtn')}
            </Button>
            <Button variant="primary" onClick={handleConfirmRequest} disabled={promoValidating}>
              {t('student.explore.confirmModal.confirmBtn')}
            </Button>
          </>
        }
      >
        <div className="details-stack" style={{ gap: 14 }}>
          <div className="text-h3">{course.title[locale]}</div>

          {appliedPromo && appliedPromo.valid ? (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--brand-teal-soft)',
                border: '1px solid var(--brand-teal)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 700,
                    color: 'var(--brand-teal-text)',
                  }}
                >
                  <Ticket size={16} aria-hidden="true" />
                  <bdi className="ltr-inline">{appliedPromo.code}</bdi>
                  <span>· -{appliedPromo.discountPercent}%</span>
                </span>
                <Button size="sm" variant="tertiary" onClick={handleRemovePromo}>
                  <X size={14} aria-hidden="true" /> {isAr ? 'إزالة' : 'Remove'}
                </Button>
              </div>

              <div className="meta-kv-list" style={{ gap: 6 }}>
                <div className="meta-kv-row">
                  <span>{isAr ? 'السعر الأصلي' : 'Original Price'}</span>
                  <span style={{ textDecoration: 'line-through', color: 'var(--text-secondary)' }}>
                    {(appliedPromo.originalPrice ?? course.pricing.priceAmount).toLocaleString()}{' '}
                    {appliedPromo.currency ?? course.pricing.currency}
                  </span>
                </div>
                <div className="meta-kv-row">
                  <span>{isAr ? 'الخصم' : 'Discount'}</span>
                  <strong style={{ color: 'var(--brand-teal-text)' }}>
                    <bdi className="ltr-inline">
                      {appliedPromo.code} · -{appliedPromo.discountPercent}% · -
                      {(appliedPromo.discountAmount ?? 0).toLocaleString()}{' '}
                      {appliedPromo.currency ?? course.pricing.currency}
                    </bdi>
                  </strong>
                </div>
                <div className="meta-kv-row" style={{ paddingBlockStart: 4, borderTop: '1px solid var(--border)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {isAr ? 'السعر النهائي المطلوب' : 'Final Price'}
                  </strong>
                  <strong style={{ color: 'var(--success)', fontSize: '1.05rem' }}>
                    {appliedPromo.finalPrice === 0
                      ? isAr
                        ? 'مجاني 100%'
                        : '100% Free'
                      : `${(appliedPromo.finalPrice ?? course.pricing.priceAmount).toLocaleString()} ${appliedPromo.currency ?? course.pricing.currency}`}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="meta-kv-list">
              <div className="meta-kv-row">
                <span>{t('admin.enrollmentOversight.priceColumn')}</span>
                <strong>
                  {course.pricing.isFree
                    ? t('admin.paymentStatuses.not_required')
                    : `${course.pricing.priceAmount.toLocaleString()} ${course.pricing.currency}`}
                </strong>
              </div>
            </div>
          )}

          {isPaidCourse && !appliedPromo ? (
            <div className="details-stack" style={{ gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <div style={{ flex: 1 }}>
                  <Input
                    label={
                      isAr
                        ? 'أدخل البرومو كود (إن وجد) للحصول على خصم'
                        : 'Enter Promo Code (Optional)'
                    }
                    placeholder="ATHAR-XXXXXX"
                    dir="ltr"
                    value={promoInput}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase());
                      if (promoError) setPromoError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleApplyPromo();
                      }
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={promoValidating}
                  disabled={promoValidating || !promoInput.trim()}
                  onClick={() => void handleApplyPromo()}
                  style={{ height: 42 }}
                >
                  <Ticket size={15} aria-hidden="true" /> {isAr ? 'تطبيق' : 'Apply'}
                </Button>
              </div>
              {promoError ? <Alert variant="error" title={promoError} /> : null}
            </div>
          ) : null}

          <Textarea
            label={t('instructor.selfService.proposal.enrollmentNotes')}
            rows={2}
            value={studentMessage}
            onChange={(e) => setStudentMessage(e.target.value)}
          />
          <Alert variant="info" title={t('instructor.selfService.enrollments.businessNoticeTitle')}>
            {course.pricing.paymentInstructions[locale]}
          </Alert>
        </div>
      </Modal>
    </div>
  );
}
