import { Award, CheckCircle2, Clock, Download, Eye, FileCheck, Send, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { CertificatePreview } from '../../../components/shared/CertificatePreview';
import { Alert, Badge, Button, Card, EmptyState, Input, Modal } from '../../../components/ui';
import type { LiveCertificateRecord } from '../../../services/certificateService';
import { downloadCertificatePdf, formatCourseHoursLabel } from '../../../utils/certificatePdf';
import { CourseProgressBar } from '../components/CourseProgressBar';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function CertificatesPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const { courses } = usePlatformDemo();
  const {
    liveCertificates,
    enrolledCourses,
    getCourseProgress,
    profile,
    requestCourseCertificate,
  } = useStudentDemo();

  const [previewCert, setPreviewCert] = useState<LiveCertificateRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [requestTargetSlug, setRequestTargetSlug] = useState<string | null>(null);
  const [prefNameAr, setPrefNameAr] = useState('');
  const [prefNameEn, setPrefNameEn] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const approvedCerts = liveCertificates.filter((c) => c.status === 'approved');

  const completedCoursesNotApproved = enrolledCourses
    .map((rec) => {
      const course = courses.find((c) => c.slug === rec.courseSlug);
      const progress = getCourseProgress(rec.courseSlug);
      const cert = liveCertificates.find((c) => c.courseSlug === rec.courseSlug);
      if (!course || progress.total === 0 || progress.percent < 100) return null;
      if (cert?.status === 'approved') return null;
      return { rec, course, progress, cert };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const inProgressEligible = enrolledCourses
    .map((rec) => {
      const course = courses.find((c) => c.slug === rec.courseSlug);
      const progress = getCourseProgress(rec.courseSlug);
      if (!course || progress.percent >= 100) return null;
      return { rec, course, progress };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const openRequestModal = (courseSlug: string) => {
    setRequestTargetSlug(courseSlug);
    setPrefNameAr(profile.fullName.ar || profile.fullName.en || '');
    setPrefNameEn(profile.fullName.en || profile.fullName.ar || '');
    setRequestError(null);
  };

  const handleSubmitRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (!requestTargetSlug) return;
    setSubmittingReq(true);
    setRequestError(null);
    const res = await requestCourseCertificate(
      requestTargetSlug,
      prefNameAr.trim() || undefined,
      prefNameEn.trim() || undefined,
    );
    setSubmittingReq(false);
    if (!res.ok) {
      setRequestError(
        res.error ||
          (isAr ? 'تعذر إرسال طلب الشهادة.' : 'Failed to submit certificate request.'),
      );
      return;
    }
    setRequestTargetSlug(null);
    setRequestFeedback(
      isAr
        ? 'تم إنشاء مسودة الشهادة وإرسال الطلب لمحاضر الدورة بنجاح! سيصلك إشعار فور اعتمادها لتتمكن من تحميلها كـ PDF.'
        : 'Certificate draft generated and sent to your course instructor for approval! You will be notified as soon as it is ready to download as PDF.',
    );
  };

  const handleDownloadPdf = async (cert: LiveCertificateRecord) => {
    setDownloadingId(cert.id);
    setDownloadError(null);
    try {
      await downloadCertificatePdf(cert, locale);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر توليد ملف PDF للشهادة.'
            : 'Failed to generate certificate PDF.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('student.certificates.title')}
        subtitle={
          isAr
            ? 'بعد إتمام 100% من دروس أي دورة، قدّم طلبك لتُنشأ الشهادة تلقائياً ويعتمدها المحاضر ثم حمّلها كملف PDF رسمي.'
            : 'Complete 100% of a course, request your auto-generated certificate for instructor approval, and download it as an official PDF.'
        }
        breadcrumbs={[
          { label: t('student.nav.dashboard'), to: '/student' },
          { label: t('student.nav.certificates') },
        ]}
      />

      {requestFeedback ? (
        <Alert variant="success" title={isAr ? 'تم إرسال طلب الشهادة' : 'Certificate Requested'}>
          {requestFeedback}
        </Alert>
      ) : null}

      {downloadError ? <Alert variant="error" title={downloadError} /> : null}

      {/* Section 1: Approved Certificates (Ready for PDF Download) */}
      <section className="details-stack" style={{ gap: 14 }}>
        <h2 className="text-h2">
          {isAr ? 'الشهادات المعتمدة (جاهزة للتحميل PDF)' : 'Approved Certificates (PDF Ready)'}
        </h2>
        {approvedCerts.length > 0 ? (
          <div className="grid-2">
            {approvedCerts.map((cert) => (
              <Card key={cert.id} className="feature-card" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div className="feature-card__icon feature-card__icon--teal" aria-hidden="true">
                    <Award size={20} />
                  </div>
                  <Badge variant="success">
                    <CheckCircle2 size={12} aria-hidden="true" />{' '}
                    {isAr ? 'شهادة معتمدة' : 'Approved & Verified'}
                  </Badge>
                </div>

                <div>
                  <h3 className="text-h3">{cert.courseTitle[locale]}</h3>
                  <div className="text-small" style={{ color: 'var(--brand-blue)', fontWeight: 700, marginBlockStart: 4 }}>
                    {cert.studentName[locale]}
                  </div>
                </div>

                <div className="text-caption" style={{ color: 'var(--text-secondary)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span>{formatCourseHoursLabel(cert.courseHours, locale)}</span>
                  <span>·</span>
                  <span>{cert.completionDate}</span>
                  <span>·</span>
                  <bdi className="ltr-inline">{cert.certificateCode}</bdi>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBlockStart: 'auto', paddingBlockStart: 6 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPreviewCert(cert)}
                  >
                    <Eye size={14} aria-hidden="true" />{' '}
                    {isAr ? 'معاينة الشهادة' : 'Preview'}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={downloadingId === cert.id}
                    onClick={() => void handleDownloadPdf(cert)}
                  >
                    <Download size={14} aria-hidden="true" />{' '}
                    {downloadingId === cert.id
                      ? isAr
                        ? 'جارٍ تجهيز PDF...'
                        : 'Generating PDF...'
                      : isAr
                        ? 'تحميل كـ PDF'
                        : 'Download PDF'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Award size={24} />}
            title={isAr ? 'لا توجد شهادات معتمدة بعد' : 'No Approved Certificates Yet'}
            description={
              isAr
                ? 'أكمل 100% من دروس أي دورة مسجّل بها، ثم قدّم طلب الشهادة ليراجعها المحاضر ويعتمدها.'
                : 'Finish 100% of any enrolled course and submit your certificate request for instructor approval.'
            }
          />
        )}
      </section>

      {/* Section 2: Completed 100% Courses — Ready to Request or Pending Instructor Approval */}
      {completedCoursesNotApproved.length > 0 ? (
        <section className="details-stack" style={{ gap: 14 }}>
          <h2 className="text-h2">
            {isAr ? 'دورات مكتملة 100% — طلب واعتماد الشهادة' : 'Completed Courses (100%) — Request Certificate'}
          </h2>
          <div className="grid-2">
            {completedCoursesNotApproved.map(({ course, cert }) => (
              <Card key={course.slug} className="feature-card" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <h3 className="text-h3">{course.title[locale]}</h3>
                  {cert?.status === 'pending_approval' ? (
                    <Badge variant="warning">
                      <Clock size={12} aria-hidden="true" />{' '}
                      {isAr ? 'بانتظار موافقة المحاضر' : 'Pending Instructor Approval'}
                    </Badge>
                  ) : cert?.status === 'rejected' ? (
                    <Badge variant="error">
                      {isAr ? 'بحاجة لإعادة التقديم' : 'Needs Resubmission'}
                    </Badge>
                  ) : (
                    <Badge variant="teal">
                      <FileCheck size={12} aria-hidden="true" />{' '}
                      {isAr ? 'مكتمل 100% — جاهز للطلب' : '100% Complete — Eligible'}
                    </Badge>
                  )}
                </div>

                <CourseProgressBar percent={100} />

                {cert?.status === 'pending_approval' ? (
                  <div className="text-small" style={{ color: 'var(--text-secondary)' }}>
                    {isAr
                      ? `تم إنشاء الشهادة برقم ${cert.certificateCode} (${formatCourseHoursLabel(cert.courseHours, 'ar')}) وهي الآن لدى محاضر الدورة للمراجعة والاعتماد.`
                      : `Certificate draft ${cert.certificateCode} (${formatCourseHoursLabel(cert.courseHours, 'en')}) has been generated and is awaiting instructor approval.`}
                  </div>
                ) : (
                  <>
                    {cert?.status === 'rejected' && cert.rejectionReason ? (
                      <Alert variant="warning" title={isAr ? 'ملاحظة المحاضر' : 'Instructor Note'}>
                        {cert.rejectionReason}
                      </Alert>
                    ) : null}
                    <div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => openRequestModal(course.slug)}
                      >
                        <Sparkles size={14} aria-hidden="true" />{' '}
                        {cert?.status === 'rejected'
                          ? isAr
                            ? 'تعديل الاسم وإعادة طلب الشهادة'
                            : 'Resubmit Certificate Request'
                          : isAr
                            ? 'تقديم طلب للحصول على الشهادة'
                            : 'Request Course Certificate'}
                      </Button>
                    </div>
                  </>
                )}
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {/* Section 3: Courses Still In Progress */}
      {inProgressEligible.length > 0 ? (
        <section className="details-stack" style={{ gap: 14 }}>
          <h2 className="text-h2">{t('student.certificates.inProgressTitle')}</h2>
          <div className="grid-2">
            {inProgressEligible.map(({ rec, course, progress }) => (
              <Card key={rec.courseSlug} className="feature-card" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <h3 className="text-h3">{course.title[locale]}</h3>
                  <Badge variant="neutral">
                    {t('student.certificates.progressRemaining', { percent: 100 - progress.percent })}
                  </Badge>
                </div>
                <CourseProgressBar percent={progress.percent} />
                <Link
                  to={`/student/courses/${course.slug}/lessons/${rec.lastLessonId}`}
                  className="card-inline-link"
                >
                  {t('student.myLearning.continueBtn')}
                </Link>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {/* Request Certificate Modal */}
      <Modal
        isOpen={Boolean(requestTargetSlug)}
        onClose={() => !submittingReq && setRequestTargetSlug(null)}
        title={isAr ? 'تأكيد الاسم وتقديم طلب الشهادة' : 'Confirm Certificate Name & Request'}
      >
        <form onSubmit={(e) => void handleSubmitRequest(e)} className="details-stack" style={{ gap: 12 }}>
          <Alert variant="info" title={isAr ? 'إنشاء تلقائي للشهادة' : 'Auto-Generated Certificate'}>
            {isAr
              ? 'ستُنشأ شهادتك تلقائياً باسم الدورة، وعدد الساعات التدريبية الفعلي، وتاريخ إتمامك للدورة، ولوجو أكاديمية أثر، ثم تُرسل للمحاضر لمراجعتها واعتمادها.'
              : 'Your certificate will be auto-generated with the course title, training hours, completion date, and ATHAR ACADEMY logo, then sent to your instructor for approval.'}
          </Alert>
          <Input
            label={isAr ? 'الاسم الكامل كما تريد ظهوره بالشهادة (عربي) *' : 'Full Name on Certificate (Arabic) *'}
            value={prefNameAr}
            onChange={(e) => setPrefNameAr(e.target.value)}
            required
          />
          <Input
            label={isAr ? 'الاسم الكامل (إنجليزي)' : 'Full Name on Certificate (English)'}
            value={prefNameEn}
            onChange={(e) => setPrefNameEn(e.target.value)}
          />
          {requestError ? <Alert variant="error" title={requestError} /> : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={submittingReq}
              onClick={() => setRequestTargetSlug(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={submittingReq || !prefNameAr.trim()}>
              <Send size={14} aria-hidden="true" />{' '}
              {submittingReq
                ? isAr
                  ? 'جارٍ إرسال الطلب...'
                  : 'Submitting...'
                : isAr
                  ? 'إرسال الطلب للمحاضر'
                  : 'Submit Request to Instructor'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Official Certificate Preview & PDF Download Modal */}
      <Modal
        isOpen={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        title={isAr ? 'معاينة الشهادة الرسمية' : 'Official Certificate Preview'}
        size="xl"
        footer={
          previewCert ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', width: '100%' }}>
              <Button variant="secondary" size="sm" onClick={() => setPreviewCert(null)}>
                {t('a11y.closeModal')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={downloadingId === previewCert.id}
                onClick={() => void handleDownloadPdf(previewCert)}
              >
                <Download size={14} aria-hidden="true" />{' '}
                {downloadingId === previewCert.id
                  ? isAr
                    ? 'جارٍ تجهيز PDF...'
                    : 'Generating PDF...'
                  : isAr
                    ? 'تحميل الشهادة كـ PDF'
                    : 'Download Certificate PDF'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {previewCert ? <CertificatePreview certificate={previewCert} locale={locale} /> : null}
      </Modal>
    </div>
  );
}
