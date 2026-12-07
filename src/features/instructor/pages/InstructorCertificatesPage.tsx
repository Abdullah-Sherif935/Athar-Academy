import {
  Award,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../../../app/providers/I18nProvider';
import { CertificatePreview } from '../../../components/shared/CertificatePreview';
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Textarea } from '../../../components/ui';
import type { CertificateStatus, LiveCertificateRecord } from '../../../services/certificateService';
import { downloadCertificatePdf, formatCourseHoursLabel } from '../../../utils/certificatePdf';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { useInstructorDemo } from '../context/InstructorDemoContext';

type FilterTab = 'pending_approval' | 'approved' | 'rejected' | 'all';

export function InstructorCertificatesPage() {
  const { locale } = useI18n();
  const isAr = locale === 'ar';
  const { courseCertificates, reviewCourseCertificate, refreshCertificates } = useInstructorDemo();

  const [tab, setTab] = useState<FilterTab>('pending_approval');
  const [editingCert, setEditingCert] = useState<LiveCertificateRecord | null>(null);

  // Editable template fields (pre-populated automatically from the generated certificate)
  const [studentNameAr, setStudentNameAr] = useState('');
  const [studentNameEn, setStudentNameEn] = useState('');
  const [courseTitleAr, setCourseTitleAr] = useState('');
  const [courseTitleEn, setCourseTitleEn] = useState('');
  const [courseHours, setCourseHours] = useState('1');
  const [completionDate, setCompletionDate] = useState('');
  const [instructorNameAr, setInstructorNameAr] = useState('');
  const [instructorNameEn, setInstructorNameEn] = useState('');
  const [customNoteAr, setCustomNoteAr] = useState('');
  const [customNoteEn, setCustomNoteEn] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openReviewModal = (cert: LiveCertificateRecord) => {
    setEditingCert(cert);
    setStudentNameAr(cert.studentName.ar);
    setStudentNameEn(cert.studentName.en);
    setCourseTitleAr(cert.courseTitle.ar);
    setCourseTitleEn(cert.courseTitle.en);
    setCourseHours(String(cert.courseHours));
    setCompletionDate(cert.completionDate);
    setInstructorNameAr(cert.instructorName.ar);
    setInstructorNameEn(cert.instructorName.en);
    setCustomNoteAr(cert.customNote.ar);
    setCustomNoteEn(cert.customNote.en);
    setRejectionReason(cert.rejectionReason ?? '');
    setErrorMsg(null);
  };

  const pendingCount = courseCertificates.filter((c) => c.status === 'pending_approval').length;
  const approvedCount = courseCertificates.filter((c) => c.status === 'approved').length;
  const rejectedCount = courseCertificates.filter((c) => c.status === 'rejected').length;

  const filtered = courseCertificates.filter((c) => (tab === 'all' ? true : c.status === tab));

  const liveDraftCertificate: LiveCertificateRecord | null = editingCert
    ? {
        ...editingCert,
        studentName: { ar: studentNameAr || editingCert.studentName.ar, en: studentNameEn || editingCert.studentName.en },
        courseTitle: { ar: courseTitleAr || editingCert.courseTitle.ar, en: courseTitleEn || editingCert.courseTitle.en },
        courseHours: Math.max(0.5, Number(courseHours) || editingCert.courseHours),
        completionDate: completionDate || editingCert.completionDate,
        instructorName: {
          ar: instructorNameAr || editingCert.instructorName.ar,
          en: instructorNameEn || editingCert.instructorName.en,
        },
        customNote: { ar: customNoteAr, en: customNoteEn },
      }
    : null;

  const handleAction = async (action: 'approve' | 'update' | 'reject') => {
    if (!editingCert) return;
    setSaving(true);
    setErrorMsg(null);
    const res = await reviewCourseCertificate({
      certificateId: editingCert.id,
      action,
      studentNameAr: studentNameAr.trim(),
      studentNameEn: studentNameEn.trim(),
      courseTitleAr: courseTitleAr.trim(),
      courseTitleEn: courseTitleEn.trim(),
      courseHours: Math.max(0.5, Number(courseHours) || editingCert.courseHours),
      completionDate,
      instructorNameAr: instructorNameAr.trim(),
      instructorNameEn: instructorNameEn.trim(),
      customNoteAr: customNoteAr.trim(),
      customNoteEn: customNoteEn.trim(),
      rejectionReason: action === 'reject' ? rejectionReason.trim() : undefined,
    });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(
        res.error || (isAr ? 'تعذر حفظ إجراء الشهادة.' : 'Failed to update certificate.'),
      );
      return;
    }
    setEditingCert(null);
    setFeedback(
      action === 'approve'
        ? isAr
          ? 'تم اعتماد الشهادة وإصدارها للطالب بنجاح! أصبح بإمكانه الآن تحميلها كملف PDF.'
          : 'Certificate approved and issued! The student can now download it as PDF.'
        : action === 'reject'
          ? isAr
            ? 'تم رفض الطلب وإشعار الطالب بسبب المراجعة.'
            : 'Certificate request rejected and student notified.'
          : isAr
            ? 'تم حفظ تعديلات الشهادة بنجاح.'
            : 'Certificate edits saved successfully.',
    );
  };

  const renderStatusBadge = (status: CertificateStatus) => {
    if (status === 'approved') {
      return (
        <Badge variant="success">
          <CheckCircle2 size={12} aria-hidden="true" /> {isAr ? 'معتمدة' : 'Approved'}
        </Badge>
      );
    }
    if (status === 'rejected') {
      return (
        <Badge variant="error">
          <XCircle size={12} aria-hidden="true" /> {isAr ? 'مرفوضة' : 'Rejected'}
        </Badge>
      );
    }
    return (
      <Badge variant="warning">
        <Clock size={12} aria-hidden="true" /> {isAr ? 'بانتظار الاعتماد' : 'Pending Approval'}
      </Badge>
    );
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={isAr ? 'مراجعة واعتماد شهادات الدورات' : 'Course Certificates Review & Approval'}
        subtitle={
          isAr
            ? 'تُنشأ الشهادة تلقائياً ببيانات الطالب والدورة وعدد الساعات والتاريخ فور إتمام الطالب 100% — راجعها، عدّل عليها عند الحاجة، واعتمدها.'
            : 'Certificates auto-populate with student name, course title, training hours, and completion date upon 100% completion — review, edit if needed, and approve.'
        }
        breadcrumbs={[
          { label: isAr ? 'لوحة المدرب' : 'Instructor Dashboard', to: '/instructor' },
          { label: isAr ? 'الشهادات' : 'Certificates' },
        ]}
        action={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void refreshCertificates()}
          >
            <RefreshCw size={14} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
          </Button>
        }
      />

      {feedback ? <Alert variant="success" title={feedback} /> : null}

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button
          type="button"
          size="sm"
          variant={tab === 'pending_approval' ? 'primary' : 'secondary'}
          onClick={() => setTab('pending_approval')}
        >
          {isAr ? `بانتظار الاعتماد (${pendingCount})` : `Pending (${pendingCount})`}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'approved' ? 'primary' : 'secondary'}
          onClick={() => setTab('approved')}
        >
          {isAr ? `معتمدة (${approvedCount})` : `Approved (${approvedCount})`}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'rejected' ? 'primary' : 'secondary'}
          onClick={() => setTab('rejected')}
        >
          {isAr ? `مرفوضة (${rejectedCount})` : `Rejected (${rejectedCount})`}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'all' ? 'primary' : 'secondary'}
          onClick={() => setTab('all')}
        >
          {isAr ? `الكل (${courseCertificates.length})` : `All (${courseCertificates.length})`}
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Award size={24} />}
          title={
            tab === 'pending_approval'
              ? isAr
                ? 'لا توجد طلبات شهادات بانتظار الاعتماد'
                : 'No Pending Certificate Requests'
              : isAr
                ? 'لا توجد شهادات في هذا القسم'
                : 'No Certificates Found'
          }
          description={
            isAr
              ? 'ستظهر هنا تلقائياً طلبات الشهادات فور إتمام أي طالب 100% من إحدى دوراتك وتقديمه للطلب.'
              : 'Certificate requests will appear here automatically once a student finishes 100% of your course and requests issuance.'
          }
        />
      ) : (
        <div className="grid-2">
          {filtered.map((cert) => (
            <Card key={cert.id} className="feature-card" style={{ gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div className="feature-card__icon feature-card__icon--teal" aria-hidden="true">
                  <Award size={20} />
                </div>
                {renderStatusBadge(cert.status)}
              </div>

              <div>
                <h2 className="text-h3">{cert.studentName[locale]}</h2>
                {cert.studentEmail ? (
                  <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                    {cert.studentEmail}
                  </div>
                ) : null}
                <div className="text-small" style={{ color: 'var(--brand-blue)', fontWeight: 700, marginBlockStart: 4 }}>
                  {cert.courseTitle[locale]}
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
                  variant="primary"
                  size="sm"
                  onClick={() => openReviewModal(cert)}
                >
                  <Edit3 size={14} aria-hidden="true" />{' '}
                  {cert.status === 'pending_approval'
                    ? isAr
                      ? 'مراجعة وتعديل / اعتماد'
                      : 'Review, Edit & Approve'
                    : isAr
                      ? 'معاينة وتعديل الشهادة'
                      : 'Preview & Edit Certificate'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Instructor Review, Live Edit & Approve Modal */}
      <Modal
        isOpen={Boolean(editingCert)}
        onClose={() => !saving && setEditingCert(null)}
        title={isAr ? 'مراجعة وتعديل واعتماد الشهادة' : 'Review, Customize & Approve Certificate'}
        size="xl"
      >
        {liveDraftCertificate ? (
          <div className="details-stack" style={{ gap: 16 }}>
            {/* Live WYSIWYG Preview */}
            <CertificatePreview certificate={liveDraftCertificate} locale={locale} />

            {/* Editable Fields */}
            <div className="grid-2">
              <Input
                label={isAr ? 'اسم الطالب (عربي)' : 'Student Name (Arabic)'}
                value={studentNameAr}
                onChange={(e) => setStudentNameAr(e.target.value)}
              />
              <Input
                label={isAr ? 'اسم الطالب (إنجليزي)' : 'Student Name (English)'}
                value={studentNameEn}
                onChange={(e) => setStudentNameEn(e.target.value)}
              />
              <Input
                label={isAr ? 'اسم الدورة (عربي)' : 'Course Title (Arabic)'}
                value={courseTitleAr}
                onChange={(e) => setCourseTitleAr(e.target.value)}
              />
              <Input
                label={isAr ? 'اسم الدورة (إنجليزي)' : 'Course Title (English)'}
                value={courseTitleEn}
                onChange={(e) => setCourseTitleEn(e.target.value)}
              />
              <Input
                label={isAr ? 'عدد الساعات التدريبية' : 'Training Hours'}
                type="number"
                step="0.5"
                min="0.5"
                value={courseHours}
                onChange={(e) => setCourseHours(e.target.value)}
              />
              <Input
                label={isAr ? 'تاريخ إتمام الدورة' : 'Completion Date'}
                type="date"
                value={completionDate}
                onChange={(e) => setCompletionDate(e.target.value)}
              />
              <Input
                label={isAr ? 'اسم المحاضر على الشهادة (عربي)' : 'Instructor Name (Arabic)'}
                value={instructorNameAr}
                onChange={(e) => setInstructorNameAr(e.target.value)}
              />
              <Input
                label={isAr ? 'اسم المحاضر على الشهادة (إنجليزي)' : 'Instructor Name (English)'}
                value={instructorNameEn}
                onChange={(e) => setInstructorNameEn(e.target.value)}
              />
            </div>

            <div className="grid-2">
              <Input
                label={isAr ? 'ملاحظة تقدير اختيارية (عربي)' : 'Optional Distinction Note (Arabic)'}
                placeholder={isAr ? 'مثال: بتقدير امتياز مع مرتبة الشرف' : 'Optional Arabic note'}
                value={customNoteAr}
                onChange={(e) => setCustomNoteAr(e.target.value)}
              />
              <Input
                label={isAr ? 'ملاحظة تقدير اختيارية (إنجليزي)' : 'Optional Distinction Note (English)'}
                placeholder="e.g. With Honors & Distinction"
                value={customNoteEn}
                onChange={(e) => setCustomNoteEn(e.target.value)}
              />
            </div>

            {editingCert?.status !== 'approved' ? (
              <Textarea
                label={isAr ? 'سبب الرفض (في حال الرفض فقط)' : 'Rejection Reason (only if rejecting)'}
                rows={2}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            ) : null}

            {errorMsg ? <Alert variant="error" title={errorMsg} /> : null}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={downloadingPdf}
                  onClick={async () => {
                    setDownloadingPdf(true);
                    try {
                      await downloadCertificatePdf(liveDraftCertificate, locale);
                    } finally {
                      setDownloadingPdf(false);
                    }
                  }}
                >
                  <Download size={14} aria-hidden="true" />{' '}
                  {downloadingPdf
                    ? isAr
                      ? 'جارٍ التحميل...'
                      : 'Generating...'
                    : isAr
                      ? 'معاينة PDF'
                      : 'Preview PDF'}
                </Button>
                {editingCert?.status !== 'approved' ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleAction('reject')}
                  >
                    <XCircle size={14} aria-hidden="true" /> {isAr ? 'رفض الطلب' : 'Reject'}
                  </Button>
                ) : null}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleAction('update')}
                >
                  <Save size={14} aria-hidden="true" />{' '}
                  {isAr ? 'حفظ التعديلات فقط' : 'Save Edits Only'}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleAction('approve')}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />{' '}
                  {saving
                    ? isAr
                      ? 'جارٍ الحفظ...'
                      : 'Saving...'
                    : editingCert?.status === 'approved'
                      ? isAr
                        ? 'حفظ وإعادة إصدار الشهادة'
                        : 'Save & Re-issue'
                      : isAr
                        ? 'اعتماد وإصدار الشهادة للطالب'
                        : 'Approve & Issue Certificate'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
