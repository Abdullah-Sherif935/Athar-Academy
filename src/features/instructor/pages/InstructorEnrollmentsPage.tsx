import { Check, CheckCircle2, ClipboardCheck, Copy, Mail, ShieldAlert, Ticket, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { Alert, Badge, Button, Card, EmptyState, Modal, Select, Textarea } from '../../../components/ui';
import type { EnrollmentRequestRecord, EnrollmentRequestStatus } from '../../../data/mock/student';
import {
  fetchInstructorMyPromoCodes,
  type PromoCodeRecord,
} from '../../../services/promoCodeService';
import { AdminStatusBadge } from '../../admin/components/AdminStatusBadge';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorEnrollmentsPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const isAr = locale === 'ar';
  const { courses, students } = usePlatformDemo();
  const {
    isInstructorDisabled,
    assignedCourses,
    assignedEnrollmentRequests,
    assignedDisputes,
    canConfirmPaymentForCourse,
    acceptEnrollmentForPayment,
    confirmDirectPayment,
    rejectEnrollment,
    cancelEnrollment,
  } = useInstructorDemo();

  const [courseFilter, setCourseFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EnrollmentRequestStatus>('all');
  const [confirmTarget, setConfirmTarget] = useState<EnrollmentRequestRecord | null>(null);
  const [declarationChecked, setDeclarationChecked] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [myPromoCodes, setMyPromoCodes] = useState<PromoCodeRecord[]>([]);
  const [copiedPromoId, setCopiedPromoId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetchInstructorMyPromoCodes().then(({ promoCodes }) => {
      if (active) setMyPromoCodes(promoCodes);
    });
    return () => {
      active = false;
    };
  }, [user]);

  const handleCopyPromoCode = async (promo: PromoCodeRecord) => {
    try {
      await navigator.clipboard.writeText(promo.code);
      setCopiedPromoId(promo.id);
      window.setTimeout(() => {
        setCopiedPromoId((prev) => (prev === promo.id ? null : prev));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const formatPromoExpiry = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  };

  const filtered = useMemo(
    () =>
      assignedEnrollmentRequests.filter((r) => {
        if (courseFilter !== 'all' && r.courseSlug !== courseFilter) return false;
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        return true;
      }),
    [assignedEnrollmentRequests, courseFilter, statusFilter],
  );

  if (isInstructorDisabled) {
    return (
      <Alert variant="error" title={t('instructor.selfService.revokedTitle')}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ShieldAlert size={16} aria-hidden="true" />
          {t('instructor.selfService.revokedBody')}
        </span>
      </Alert>
    );
  }

  const stats = {
    total: assignedEnrollmentRequests.length,
    pending: assignedEnrollmentRequests.filter((r) => r.status === 'pending').length,
    awaitingPayment: assignedEnrollmentRequests.filter((r) => r.status === 'awaiting_payment').length,
    confirmed: assignedEnrollmentRequests.filter((r) => r.paymentStatus === 'confirmed').length,
    active: assignedEnrollmentRequests.filter((r) => r.status === 'active' || r.status === 'approved').length,
    rejected: assignedEnrollmentRequests.filter((r) => r.status === 'rejected').length,
  };

  const handleConfirmPayment = () => {
    if (!confirmTarget || !declarationChecked) return;
    confirmDirectPayment(confirmTarget.id);
    setConfirmTarget(null);
    setDeclarationChecked(false);
  };

  const handleConfirmReject = () => {
    if (!rejectTargetId) return;
    rejectEnrollment(rejectTargetId, rejectReason);
    setRejectTargetId(null);
    setRejectReason('');
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('instructor.selfService.enrollments.title')}
        subtitle={t('instructor.selfService.enrollments.subtitle')}
        breadcrumbs={[
          { label: t('instructor.nav.dashboard'), to: '/instructor' },
          { label: t('instructor.nav.enrollments') },
        ]}
      />

      <Alert variant="info" title={t('instructor.selfService.enrollments.businessNoticeTitle')}>
        {t('instructor.selfService.enrollments.businessNoticeBody')}
      </Alert>

      {/* Assigned Campaign Promo Codes */}
      {myPromoCodes.length > 0 ? (
        <Card className="details-stack" style={{ gap: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Ticket size={18} style={{ color: 'var(--brand-teal-text)' }} aria-hidden="true" />
              <h2 className="text-h3">
                {isAr
                  ? 'أكواد الخصم الموزّعة لك للحملات الإعلانية'
                  : 'Your Assigned Campaign Promo Codes'}
              </h2>
            </div>
            <Badge variant="teal">
              {myPromoCodes.length}{' '}
              {isAr ? (myPromoCodes.length === 1 ? 'كود' : 'أكواد') : myPromoCodes.length === 1 ? 'code' : 'codes'}
            </Badge>
          </div>

          <div className="grid-2">
            {myPromoCodes.map((promo) => {
              const isExpired =
                Boolean(promo.expiresAt) && new Date(promo.expiresAt).getTime() <= Date.now();
              const isLimitReached = promo.remainingStudents <= 0;
              const isActiveNow = promo.isActive && !isExpired && !isLimitReached;
              const isCopied = copiedPromoId === promo.id;
              const usedPct = Math.min(
                100,
                Math.round(
                  (promo.usedStudentsCount / Math.max(1, promo.maxUniqueStudents)) * 100,
                ),
              );

              return (
                <div
                  key={promo.id}
                  style={{
                    padding: 14,
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: 'var(--surface-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <code
                        dir="ltr"
                        style={{
                          fontWeight: 800,
                          fontSize: '0.95rem',
                          letterSpacing: '0.04em',
                          padding: '4px 10px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--surface)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {promo.code}
                      </code>
                      <Badge variant="teal">-{promo.discountPercent}%</Badge>
                      <Badge variant={isActiveNow ? 'success' : isExpired ? 'warning' : 'neutral'}>
                        {isActiveNow
                          ? isAr
                            ? 'نشط'
                            : 'Active'
                          : !promo.isActive
                            ? isAr
                              ? 'موقوف'
                              : 'Inactive'
                            : isExpired
                              ? isAr
                                ? 'منتهي الصلاحية'
                                : 'Expired'
                              : isAr
                                ? 'مكتمل الحد'
                                : 'Limit Reached'}
                      </Badge>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleCopyPromoCode(promo)}
                    >
                      {isCopied ? (
                        <>
                          <Check size={14} style={{ color: 'var(--success)' }} aria-hidden="true" />
                          <span>{isAr ? 'تم النسخ' : 'Copied'}</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} aria-hidden="true" />
                          <span>{isAr ? 'نسخ الكود' : 'Copy Code'}</span>
                        </>
                      )}
                    </Button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Badge variant={promo.scope === 'instructor_courses' ? 'brand' : 'neutral'}>
                      {promo.scope === 'instructor_courses'
                        ? isAr
                          ? 'دوراتك فقط'
                          : 'Your Courses Only'
                        : isAr
                          ? 'كل دورات المنصة'
                          : 'All Platform Courses'}
                    </Badge>
                    <Badge variant="neutral">
                      {isAr
                        ? `حتى ${promo.maxCoursesPerStudent} ${promo.maxCoursesPerStudent === 1 ? 'دورة' : 'دورات'}/طالب`
                        : `Up to ${promo.maxCoursesPerStudent} ${promo.maxCoursesPerStudent === 1 ? 'course' : 'courses'}/student`}
                    </Badge>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div
                      className="text-caption"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Users size={13} aria-hidden="true" />
                        {isAr ? 'المقاعد المتبقية للطلاب:' : 'Remaining student slots:'}{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          <bdi className="ltr-inline">
                            {promo.remainingStudents} / {promo.maxUniqueStudents}
                          </bdi>
                        </strong>
                      </span>
                      <span>
                        {isAr ? 'ينتهي:' : 'Expires:'} {formatPromoExpiry(promo.expiresAt)}
                      </span>
                    </div>
                    <div
                      style={{
                        width: '100%',
                        height: 6,
                        borderRadius: 'var(--radius-full)',
                        background: 'var(--surface)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${usedPct}%`,
                          height: '100%',
                          borderRadius: 'var(--radius-full)',
                          background: isLimitReached ? 'var(--brand-orange)' : 'var(--brand-teal)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Stats Strip */}
      <div className="admin-stats-grid">
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.total')}</span>
          <div className="student-stat-card__value">{stats.total}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.pending')}</span>
          <div className="student-stat-card__value">{stats.pending}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.awaitingPayment')}</span>
          <div className="student-stat-card__value">{stats.awaitingPayment}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.confirmed')}</span>
          <div className="student-stat-card__value">{stats.confirmed}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.active')}</span>
          <div className="student-stat-card__value">{stats.active}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">{t('instructor.selfService.enrollments.stats.rejected')}</span>
          <div className="student-stat-card__value">{stats.rejected}</div>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <div className="admin-filter-bar">
          <div style={{ flex: '1 1 220px' }}>
            <Select
              aria-label={t('admin.common.allCourses')}
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            >
              <option value="all">{t('admin.common.allCourses')}</option>
              {assignedCourses.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.title[locale]}
                </option>
              ))}
            </Select>
          </div>
          <div style={{ flex: '0 1 200px' }}>
            <Select
              aria-label={t('admin.common.allStatuses')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | EnrollmentRequestStatus)}
            >
              <option value="all">{t('admin.common.allStatuses')}</option>
              <option value="pending">{t('admin.statuses.pending')}</option>
              <option value="awaiting_payment">{t('admin.statuses.awaiting_payment')}</option>
              <option value="active">{t('admin.statuses.active')}</option>
              <option value="rejected">{t('admin.statuses.rejected')}</option>
              <option value="cancelled">{t('admin.statuses.cancelled')}</option>
              <option value="suspended">{t('admin.statuses.suspended')}</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Enrollment Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck size={24} />}
          title={t('admin.enrollments.empty')}
          description={t('instructor.selfService.enrollments.subtitle')}
        />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>{t('admin.enrollments.columns.student')}</th>
                <th>{t('admin.enrollments.columns.course')}</th>
                <th>{t('admin.enrollments.columns.date')}</th>
                <th>{t('admin.enrollmentOversight.priceColumn')}</th>
                <th>{t('admin.enrollmentOversight.paymentStatus')}</th>
                <th>{t('admin.enrollments.columns.status')}</th>
                <th>{t('admin.common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((req) => {
                const student = students.find((s) => s.id === req.studentId);
                const course = courses.find((c) => c.slug === req.courseSlug);
                const canConfirm = canConfirmPaymentForCourse(req.courseSlug);

                return (
                  <tr key={req.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{student?.fullName[locale] ?? req.studentId}</div>
                      <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                        <bdi className="ltr-inline">{student?.email}</bdi>
                      </div>
                    </td>
                    <td>
                      <Link
                        to={`/instructor/enrollments/${req.id}`}
                        className="card-title-link"
                        style={{ fontWeight: 600 }}
                      >
                        {course?.title[locale] ?? req.courseSlug}
                      </Link>
                      {!canConfirm ? (
                        <div className="text-caption" style={{ color: 'var(--warning)' }}>
                          {t('instructor.selfService.enrollments.coInstructorNotice')}
                        </div>
                      ) : null}
                    </td>
                    <td>{req.requestedAt[locale]}</td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        {req.isFreeSnapshot ? (
                          <Badge variant="neutral">{t('admin.paymentStatuses.not_required')}</Badge>
                        ) : req.promoCode &&
                          req.originalPrice != null &&
                          req.originalPrice > req.priceSnapshot ? (
                          <>
                            <span
                              className="text-caption"
                              style={{
                                textDecoration: 'line-through',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {req.originalPrice.toLocaleString()} {req.currency}
                            </span>
                            <Badge variant="success">
                              {req.priceSnapshot === 0
                                ? isAr
                                  ? 'مجاني 100%'
                                  : '100% Free'
                                : `${req.priceSnapshot.toLocaleString()} ${req.currency}`}
                            </Badge>
                          </>
                        ) : (
                          <Badge variant="neutral">
                            {`${req.priceSnapshot.toLocaleString()} ${req.currency}`}
                          </Badge>
                        )}
                        {req.promoCode ? (
                          <Badge variant="teal">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Ticket size={11} aria-hidden="true" />
                              <bdi className="ltr-inline">
                                {req.promoCode}
                                {req.discountPercent ? ` · -${req.discountPercent}%` : ''}
                              </bdi>
                            </span>
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <Badge variant={req.paymentStatus === 'confirmed' ? 'success' : 'neutral'}>
                        {t(`admin.paymentStatuses.${req.paymentStatus}`)}
                      </Badge>
                    </td>
                    <td>
                      <AdminStatusBadge status={req.status} />
                    </td>
                    <td>
                      <div className="admin-table__actions">
                        <Link
                          to={`/instructor/enrollments/${req.id}`}
                          className="ui-btn ui-btn--secondary ui-btn--sm"
                        >
                          {t('admin.common.viewDetails')}
                        </Link>
                        {req.status === 'pending' ? (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => acceptEnrollmentForPayment(req.id)}
                          >
                            {t('instructor.selfService.enrollments.acceptForPaymentBtn')}
                          </Button>
                        ) : null}
                        {(req.status === 'awaiting_payment' || req.status === 'pending') &&
                        !req.isFreeSnapshot ? (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={!canConfirm}
                            onClick={() => {
                              setConfirmTarget(req);
                              setDeclarationChecked(false);
                            }}
                          >
                            <CheckCircle2 size={14} aria-hidden="true" />{' '}
                            {t('instructor.selfService.enrollments.confirmPaymentBtn')}
                          </Button>
                        ) : null}
                        {req.status === 'pending' || req.status === 'awaiting_payment' ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              setRejectTargetId(req.id);
                              setRejectReason('');
                            }}
                          >
                            {t('instructor.selfService.enrollments.rejectBtn')}
                          </Button>
                        ) : null}
                        {req.status === 'awaiting_payment' ? (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onClick={() => cancelEnrollment(req.id, 'Cancelled by instructor')}
                          >
                            {t('instructor.selfService.enrollments.cancelBtn')}
                          </Button>
                        ) : null}
                        <Link
                          to="/instructor/messages"
                          className="ui-btn ui-btn--tertiary ui-btn--sm"
                          aria-label={t('instructor.selfService.enrollments.contactStudentBtn')}
                        >
                          <Mail size={14} aria-hidden="true" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Course Disputes visible to Instructor */}
      {assignedDisputes.length > 0 ? (
        <Card className="details-stack" style={{ gap: 12 }}>
          <h2 className="text-h3">{t('admin.enrollmentOversight.disputesTitle')}</h2>
          {assignedDisputes.map((d) => {
            const course = courses.find((c) => c.slug === d.courseSlug);
            return (
              <div
                key={d.id}
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  background: 'var(--surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{course?.title[locale] ?? d.courseSlug}</strong>
                  <Badge variant={d.status === 'resolved' ? 'success' : 'warning'}>{d.status}</Badge>
                </div>
                <p className="text-small">{d.description}</p>
                {d.resolutionNote ? (
                  <Alert variant="success" title={t('admin.enrollmentOversight.resolveBtn')}>
                    {d.resolutionNote}
                  </Alert>
                ) : null}
              </div>
            );
          })}
        </Card>
      ) : null}

      {/* Direct Payment Confirmation Declaration Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={t('instructor.selfService.enrollments.confirmModalTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              {t('admin.common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!declarationChecked}
              onClick={handleConfirmPayment}
            >
              {t('instructor.selfService.enrollments.confirmSubmitBtn')}
            </Button>
          </>
        }
      >
        {confirmTarget ? (
          <div className="details-stack" style={{ gap: 12 }}>
            <Alert variant="warning" title={t('instructor.selfService.enrollments.businessNoticeTitle')}>
              {t('instructor.selfService.enrollments.confirmDisclaimer')}
            </Alert>
            <div className="meta-kv-list">
              {confirmTarget.promoCode ? (
                <>
                  <div className="meta-kv-row">
                    <span>{isAr ? 'البرومو كود' : 'Promo Code'}</span>
                    <Badge variant="teal">
                      <bdi className="ltr-inline">
                        {confirmTarget.promoCode}
                        {confirmTarget.discountPercent ? ` · -${confirmTarget.discountPercent}%` : ''}
                      </bdi>
                    </Badge>
                  </div>
                  {confirmTarget.originalPrice != null &&
                  confirmTarget.originalPrice > confirmTarget.priceSnapshot ? (
                    <div className="meta-kv-row">
                      <span>{isAr ? 'السعر الأصلي' : 'Original Price'}</span>
                      <span
                        style={{
                          textDecoration: 'line-through',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {confirmTarget.originalPrice.toLocaleString()} {confirmTarget.currency}
                      </span>
                    </div>
                  ) : null}
                </>
              ) : null}
              <div className="meta-kv-row">
                <span>
                  {confirmTarget.promoCode
                    ? isAr
                      ? 'المبلغ المطلوب بعد الخصم'
                      : 'Discounted Amount Due'
                    : t('admin.enrollmentOversight.priceColumn')}
                </span>
                <strong style={confirmTarget.promoCode ? { color: 'var(--success)' } : undefined}>
                  {confirmTarget.priceSnapshot === 0
                    ? isAr
                      ? 'مجاني 100%'
                      : '100% Free'
                    : `${confirmTarget.priceSnapshot.toLocaleString()} ${confirmTarget.currency}`}
                </strong>
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={declarationChecked}
                onChange={(e) => setDeclarationChecked(e.target.checked)}
              />
              <span className="text-small" style={{ fontWeight: 600 }}>
                {t('instructor.selfService.enrollments.confirmCheckboxLabel')}
              </span>
            </label>
          </div>
        ) : null}
      </Modal>

      {/* Reject Modal */}
      <Modal
        isOpen={Boolean(rejectTargetId)}
        onClose={() => setRejectTargetId(null)}
        title={t('admin.enrollments.rejectModal.title')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectTargetId(null)}>
              {t('admin.common.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleConfirmReject}>
              {t('admin.enrollments.rejectModal.confirm')}
            </Button>
          </>
        }
      >
        <Textarea
          label={t('admin.enrollments.rejectModal.reasonLabel')}
          placeholder={t('admin.enrollments.rejectModal.reasonPlaceholder')}
          rows={3}
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </Modal>
    </div>
  );
}
