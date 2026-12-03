import {
  Camera,
  CheckCircle2,
  Clock,
  GraduationCap,
  RefreshCw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Alert, Badge, Button, Card, Input, Textarea } from '../../../components/ui';
import {
  fetchMyInstructorApplication,
  submitInstructorApplication,
  uploadProfileAvatar,
  type InstructorApplicationRecord,
} from '../../../services/instructorApplicationService';
import { StudentPageHeader } from '../components/StudentPageHeader';

export function BecomeInstructorPage() {
  const { locale, t } = useI18n();
  const isAr = locale === 'ar';
  const { user, profile: authProfile, hasRole, refreshAuth } = useAuth();

  const [loading, setLoading] = useState(true);
  const [application, setApplication] = useState<InstructorApplicationRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form state
  const [fullNameAr, setFullNameAr] = useState(
    authProfile?.full_name_ar || authProfile?.full_name_en || '',
  );
  const [fullNameEn, setFullNameEn] = useState(
    authProfile?.full_name_en || authProfile?.full_name_ar || '',
  );
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [bioAr, setBioAr] = useState('');
  const [bioEn, setBioEn] = useState('');
  const [expertiseText, setExpertiseText] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string>(authProfile?.avatar_url ?? '');

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedOk, setSubmittedOk] = useState(false);

  const loadApplication = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const { data, error } = await fetchMyInstructorApplication(user.id);
    if (error) {
      setLoadError(error);
    } else if (data) {
      setApplication(data);
      setFullNameAr(data.fullNameAr);
      setFullNameEn(data.fullNameEn);
      setTitleAr(data.titleAr);
      setTitleEn(data.titleEn);
      setBioAr(data.bioAr);
      setBioEn(data.bioEn);
      setExpertiseText(data.expertise.join(', '));
      setLinkedinUrl(data.linkedinUrl ?? '');
      setWebsiteUrl(data.websiteUrl ?? '');
      if (data.avatarUrl) setAvatarUrl(data.avatarUrl);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadApplication();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!authProfile) return;
    setFullNameAr((prev) => prev || authProfile.full_name_ar || authProfile.full_name_en || '');
    setFullNameEn((prev) => prev || authProfile.full_name_en || authProfile.full_name_ar || '');
    setAvatarUrl((prev) => prev || authProfile.avatar_url || '');
  }, [authProfile]);

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file || !user) return;
    setUploadingAvatar(true);
    setAvatarError(null);
    const { publicUrl, error } = await uploadProfileAvatar(user.id, file);
    setUploadingAvatar(false);
    if (error || !publicUrl) {
      setAvatarError(error || (isAr ? 'تعذر رفع الصورة الشخصية.' : 'Failed to upload profile photo.'));
      return;
    }
    setAvatarUrl(publicUrl);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!fullNameAr.trim() || !fullNameEn.trim()) {
      setFormError(
        isAr
          ? 'يرجى إدخال الاسم الكامل بالعربية والإنجليزية.'
          : 'Please enter your full name in both Arabic and English.',
      );
      return;
    }
    if (!titleAr.trim() || !titleEn.trim()) {
      setFormError(
        isAr
          ? 'يرجى إدخال المسمى الوظيفي / التخصص بالعربية والإنجليزية.'
          : 'Please enter your professional title / specialty in Arabic and English.',
      );
      return;
    }

    const expertise = expertiseText
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    const res = await submitInstructorApplication({
      fullNameAr,
      fullNameEn,
      titleAr,
      titleEn,
      bioAr,
      bioEn,
      avatarUrl: avatarUrl || null,
      expertise,
      linkedinUrl: linkedinUrl || null,
      websiteUrl: websiteUrl || null,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(
        res.error ||
          (isAr ? 'تعذر إرسال الطلب حاليًا. حاول مرة أخرى.' : 'Unable to submit application right now.'),
      );
      return;
    }

    setSubmittedOk(true);
    await loadApplication();
  };

  const alreadyInstructor = hasRole('instructor');

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={isAr ? 'انضم كمحاضر في أكاديمية أثر' : 'Become an Instructor at ATHAR ACADEMY'}
        subtitle={
          isAr
            ? 'أكمل ملفك التدريبي وأضف صورتك الشخصية، وفور موافقة إدارة المنصة يتحوّل حسابك مباشرة إلى حساب محاضر.'
            : 'Complete your instructor profile and upload your photo. Once approved by administration, your account upgrades immediately to Instructor.'
        }
        breadcrumbs={[
          { label: t('student.nav.dashboard'), to: '/student' },
          { label: isAr ? 'انضم كمحاضر' : 'Become an Instructor' },
        ]}
      />

      {alreadyInstructor ? (
        <Card className="details-stack" style={{ gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <CheckCircle2 size={28} style={{ color: 'var(--success)', flexShrink: 0 }} aria-hidden="true" />
            <div>
              <h2 className="text-h3">
                {isAr ? 'حسابك مفعّل بالفعل كمحاضر!' : 'Your Account Already Has Instructor Access!'}
              </h2>
              <p className="text-small" style={{ color: 'var(--text-secondary)', marginBlockStart: 4 }}>
                {isAr
                  ? 'يمكنك الآن الدخول مباشرة إلى بوابة المحاضر لإنشاء وإدارة دوراتك.'
                  : 'You can open the Instructor Portal right now to create and manage your courses.'}
              </p>
            </div>
          </div>
          <div>
            <Link to="/instructor" className="ui-btn ui-btn--primary ui-btn--md">
              <GraduationCap size={17} aria-hidden="true" />{' '}
              {isAr ? 'الدخول إلى بوابة المحاضر' : 'Open Instructor Portal'}
            </Link>
          </div>
        </Card>
      ) : loading ? (
        <Card style={{ paddingBlock: 40, textAlign: 'center' }}>
          <div className="athar-lp__spinner" style={{ marginInline: 'auto', marginBlockEnd: 12 }} />
          <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
            {isAr ? 'جارٍ تحميل حالة الطلب...' : 'Loading application status...'}
          </p>
        </Card>
      ) : application?.status === 'pending' ? (
        <Card className="details-stack" style={{ gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Clock size={26} style={{ color: 'var(--brand-blue)', flexShrink: 0 }} aria-hidden="true" />
              <div>
                <Badge variant="info">{isAr ? 'قيد المراجعة' : 'Under Review'}</Badge>
                <h2 className="text-h3" style={{ marginBlockStart: 6 }}>
                  {isAr
                    ? 'تم استلام طلبك بنجاح وهو قيد المراجعة من الإدارة'
                    : 'Your Instructor Application Is Under Admin Review'}
                </h2>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await refreshAuth();
                await loadApplication();
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />{' '}
              {isAr ? 'تحديث الحالة' : 'Refresh Status'}
            </Button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: 14,
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border)',
              flexWrap: 'wrap',
            }}
          >
            {application.avatarUrl ? (
              <img
                src={application.avatarUrl}
                alt={application.fullNameEn}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: '999px',
                  objectFit: 'cover',
                  border: '2px solid var(--brand-teal)',
                }}
              />
            ) : (
              <div className="instructor-avatar accent-badge--teal" style={{ width: 64, height: 64 }}>
                {authProfile?.initials || 'IN'}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div className="text-body" style={{ fontWeight: 700 }}>
                {isAr ? application.fullNameAr : application.fullNameEn}
              </div>
              <div className="text-small" style={{ color: 'var(--text-secondary)' }}>
                {isAr ? application.titleAr : application.titleEn}
              </div>
              {application.expertise.length > 0 ? (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBlockStart: 8 }}>
                  {application.expertise.map((tag) => (
                    <Badge key={tag} variant="neutral">
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
            {isAr
              ? 'بمجرد موافقة المشرف العام، سيتم تحويل حسابك تلقائيًا إلى محاضر وستصلك إشعار فوري للبدء.'
              : 'As soon as the Super Admin approves your application, your account will be upgraded to Instructor automatically.'}
          </p>
        </Card>
      ) : (
        <>
          {loadError ? <Alert variant="warning" title={loadError} /> : null}
          {submittedOk ? (
            <Alert
              variant="success"
              title={isAr ? 'تم إرسال طلبك بنجاح!' : 'Application submitted successfully!'}
            />
          ) : null}
          {application?.status === 'rejected' ? (
            <Alert
              variant="error"
              title={isAr ? 'لم تتم الموافقة على الطلب السابق' : 'Previous Application Not Approved'}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <XCircle size={16} aria-hidden="true" />
                <span>
                  {application.rejectionReason ||
                    (isAr
                      ? 'يمكنك تحديث بياناتك وإعادة إرسال الطلب للمراجعة.'
                      : 'You may update your profile details below and reapply.')}
                </span>
              </div>
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="details-stack">
            {/* Personal Photo Upload Card */}
            <Card className="details-stack" style={{ gap: 14 }}>
              <h2 className="text-h3">
                {isAr ? '1. الصورة الشخصية للمحاضر' : '1. Instructor Profile Photo'}
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={isAr ? 'الصورة الشخصية' : 'Profile photo'}
                    style={{
                      width: 88,
                      height: 88,
                      borderRadius: '999px',
                      objectFit: 'cover',
                      border: '2px solid var(--brand-teal)',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    className="instructor-avatar accent-badge--teal"
                    style={{ width: 88, height: 88, fontSize: '1.5rem', flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    {authProfile?.initials || 'IN'}
                  </div>
                )}

                <div className="details-stack" style={{ gap: 8, flex: '1 1 220px' }}>
                  <p className="text-small" style={{ color: 'var(--text-secondary)', margin: 0 }}>
                    {isAr
                      ? 'ارفع صورة شخصية واضحة (JPG أو PNG أو WebP حتى 5 ميجابايت) — سيتم قصّها تلقائيًا بشكل مربع احترافي.'
                      : 'Upload a clear headshot (JPG, PNG, or WebP up to 5 MB) — automatically center-cropped to a clean square.'}
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <label
                      className="ui-btn ui-btn--secondary ui-btn--sm"
                      style={{ cursor: uploadingAvatar ? 'wait' : 'pointer' }}
                    >
                      <Camera size={15} aria-hidden="true" />{' '}
                      {uploadingAvatar
                        ? isAr
                          ? 'جارٍ الرفع...'
                          : 'Uploading...'
                        : avatarUrl
                          ? isAr
                            ? 'تغيير الصورة'
                            : 'Change Photo'
                          : isAr
                            ? 'رفع صورة شخصية'
                            : 'Upload Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingAvatar}
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          void handleAvatarUpload(f);
                        }}
                      />
                    </label>
                    {avatarUrl ? (
                      <Button
                        type="button"
                        variant="tertiary"
                        size="sm"
                        onClick={() => setAvatarUrl('')}
                      >
                        <Trash2 size={14} aria-hidden="true" />{' '}
                        {isAr ? 'إزالة' : 'Remove'}
                      </Button>
                    ) : null}
                  </div>
                  {avatarError ? <Alert variant="error" title={avatarError} /> : null}
                </div>
              </div>
            </Card>

            {/* Professional Profile Details */}
            <Card className="details-stack" style={{ gap: 14 }}>
              <h2 className="text-h3">
                {isAr ? '2. البيانات المهنية والتعريفية' : '2. Professional Profile Details'}
              </h2>

              <div className="grid-2">
                <Input
                  label={isAr ? 'الاسم الكامل بالعربية *' : 'Full Name (Arabic) *'}
                  placeholder={isAr ? 'مثال: م. عبدالله شريف' : 'e.g. م. عبدالله شريف'}
                  value={fullNameAr}
                  onChange={(e) => setFullNameAr(e.target.value)}
                  required
                />
                <Input
                  label={isAr ? 'الاسم الكامل بالإنجليزية *' : 'Full Name (English) *'}
                  placeholder="e.g. Eng. Abdullah Sherif"
                  dir="ltr"
                  value={fullNameEn}
                  onChange={(e) => setFullNameEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid-2">
                <Input
                  label={isAr ? 'المسمى الوظيفي / التخصص (عربي) *' : 'Title / Specialty (Arabic) *'}
                  placeholder={isAr ? 'مثال: محاضر هندسة ميكاترونكس وتحكم' : 'e.g. محاضر هندسة برمجيات'}
                  value={titleAr}
                  onChange={(e) => setTitleAr(e.target.value)}
                  required
                />
                <Input
                  label={isAr ? 'المسمى الوظيفي / التخصص (إنجليزي) *' : 'Title / Specialty (English) *'}
                  placeholder="e.g. Mechatronics & Control Instructor"
                  dir="ltr"
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid-2">
                <Textarea
                  label={isAr ? 'نبذة تعريفية بالعربية' : 'Biography (Arabic)'}
                  placeholder={
                    isAr
                      ? 'اكتب نبذة مختصرة عن خبرتك التدريسية والعملية...'
                      : 'Write a brief Arabic bio about your teaching and industry experience...'
                  }
                  rows={4}
                  value={bioAr}
                  onChange={(e) => setBioAr(e.target.value)}
                />
                <Textarea
                  label={isAr ? 'نبذة تعريفية بالإنجليزية' : 'Biography (English)'}
                  placeholder="Write a brief English bio about your teaching and industry experience..."
                  dir="ltr"
                  rows={4}
                  value={bioEn}
                  onChange={(e) => setBioEn(e.target.value)}
                />
              </div>

              <Input
                label={isAr ? 'مجالات الخبرة (افصل بينها بفاصلة)' : 'Areas of Expertise (comma-separated)'}
                placeholder={
                  isAr
                    ? 'مثال: MATLAB, Robotics, Control Systems, Embedded Systems'
                    : 'e.g. MATLAB, Robotics, Control Systems, TypeScript'
                }
                value={expertiseText}
                onChange={(e) => setExpertiseText(e.target.value)}
              />

              <div className="grid-2">
                <Input
                  label={isAr ? 'رابط LinkedIn (اختياري)' : 'LinkedIn URL (Optional)'}
                  placeholder="https://linkedin.com/in/..."
                  type="url"
                  dir="ltr"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                />
                <Input
                  label={isAr ? 'الموقع الشخصي أو معرض الأعمال (اختياري)' : 'Personal Website / Portfolio (Optional)'}
                  placeholder="https://..."
                  type="url"
                  dir="ltr"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                />
              </div>

              {formError ? <Alert variant="error" title={formError} /> : null}

              <div>
                <Button type="submit" variant="primary" size="lg" disabled={submitting || uploadingAvatar}>
                  <Send size={16} aria-hidden="true" />{' '}
                  {submitting
                    ? isAr
                      ? 'جارٍ إرسال الطلب...'
                      : 'Submitting...'
                    : isAr
                      ? 'إرسال طلب الانضمام كمحاضر'
                      : 'Submit Instructor Application'}
                </Button>
              </div>
            </Card>
          </form>
        </>
      )}
    </div>
  );
}
