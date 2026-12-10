import { Camera, ExternalLink, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Alert, Badge, Button, Card, Input, Textarea } from '../../../components/ui';
import { uploadProfileAvatar } from '../../../services/instructorApplicationService';
import { sanitizeExternalUrl } from '../../../utils/safeUrl';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorOwnProfilePage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const { user } = useAuth();
  const { profile, updateProfile } = useInstructorDemo();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatarUrl ?? null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [fullNameAr, setFullNameAr] = useState(profile.fullName.ar);
  const [fullNameEn, setFullNameEn] = useState(profile.fullName.en);
  const [titleAr, setTitleAr] = useState(profile.title.ar);
  const [titleEn, setTitleEn] = useState(profile.title.en);
  const [shortBioAr, setShortBioAr] = useState(profile.shortBio?.ar ?? '');
  const [shortBioEn, setShortBioEn] = useState(profile.shortBio?.en ?? '');
  const [bioAr, setBioAr] = useState(profile.biography.ar);
  const [bioEn, setBioEn] = useState(profile.biography.en);
  const [expertiseText, setExpertiseText] = useState(
    profile.expertise.map((item) => item[locale] || item.ar || item.en).join(', '),
  );
  const [linkedin, setLinkedin] = useState(profile.linkedin ?? '');
  const [website, setWebsite] = useState(profile.website ?? '');

  const [linkedinError, setLinkedinError] = useState<string | undefined>(undefined);
  const [websiteError, setWebsiteError] = useState<string | undefined>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setAvatarUrl(profile.avatarUrl ?? null);
    setFullNameAr(profile.fullName.ar);
    setFullNameEn(profile.fullName.en);
    setTitleAr(profile.title.ar);
    setTitleEn(profile.title.en);
    setShortBioAr(profile.shortBio?.ar ?? '');
    setShortBioEn(profile.shortBio?.en ?? '');
    setBioAr(profile.biography.ar);
    setBioEn(profile.biography.en);
    setExpertiseText(profile.expertise.map((item) => item[locale] || item.ar || item.en).join(', '));
    setLinkedin(profile.linkedin ?? '');
    setWebsite(profile.website ?? '');
    setLinkedinError(undefined);
    setWebsiteError(undefined);
  }, [locale, profile]);

  const handleAvatarFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !user) return;

    setAvatarError(null);
    setSaveError(null);
    setSaved(false);
    setUploadingAvatar(true);

    const { publicUrl, error } = await uploadProfileAvatar(user.id, file);
    if (error || !publicUrl) {
      setAvatarError(error || (isAr ? 'تعذر رفع الصورة الشخصية.' : 'Failed to upload profile photo.'));
      setUploadingAvatar(false);
      return;
    }

    const persistRes = await updateProfile({ avatarUrl: publicUrl });
    setUploadingAvatar(false);
    if (persistRes.error) {
      setAvatarError(persistRes.error);
      return;
    }

    setAvatarUrl(publicUrl);
    setSaved(true);
  };

  const handleRemoveAvatar = async () => {
    if (!user || !avatarUrl) return;
    setAvatarError(null);
    setUploadingAvatar(true);
    const persistRes = await updateProfile({ avatarUrl: null });
    setUploadingAvatar(false);
    if (persistRes.error) {
      setAvatarError(persistRes.error);
      return;
    }
    setAvatarUrl(null);
    setSaved(true);
  };

  const parsedExpertise = expertiseText
    .split(/[,،]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((label) => ({ ar: label, en: label }));

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setSaveError(null);
    setSaved(false);

    const trimmedWebsite = website.trim();
    let sanitizedWebsite = '';
    if (trimmedWebsite) {
      const safe = sanitizeExternalUrl(trimmedWebsite);
      if (!safe) {
        setWebsiteError(
          isAr
            ? 'يرجى إدخال رابط موقع صحيح يبدأ بـ http:// أو https://'
            : 'Please enter a valid website URL starting with http:// or https://',
        );
        return;
      }
      sanitizedWebsite = safe;
    }
    setWebsiteError(undefined);

    const trimmedLinkedin = linkedin.trim();
    let sanitizedLinkedin = '';
    if (trimmedLinkedin) {
      const safe = sanitizeExternalUrl(trimmedLinkedin);
      if (!safe) {
        setLinkedinError(
          isAr
            ? 'يرجى إدخال رابط LinkedIn صحيح يبدأ بـ http:// أو https://'
            : 'Please enter a valid LinkedIn URL starting with http:// or https://',
        );
        return;
      }
      sanitizedLinkedin = safe;
    }
    setLinkedinError(undefined);

    const nextNameAr = fullNameAr.trim() || fullNameEn.trim() || profile.fullName.ar;
    const nextNameEn = fullNameEn.trim() || fullNameAr.trim() || profile.fullName.en;
    const nextTitleAr = titleAr.trim() || titleEn.trim();
    const nextTitleEn = titleEn.trim() || titleAr.trim();

    setSaving(true);
    const res = await updateProfile({
      fullName: { ar: nextNameAr, en: nextNameEn },
      title: { ar: nextTitleAr, en: nextTitleEn },
      shortBio: {
        ar: shortBioAr.trim() || bioAr.trim(),
        en: shortBioEn.trim() || bioEn.trim(),
      },
      biography: { ar: bioAr.trim(), en: bioEn.trim() },
      expertise: parsedExpertise,
      website: sanitizedWebsite,
      linkedin: sanitizedLinkedin,
    });
    setSaving(false);

    if (res.error) {
      setSaveError(res.error);
      return;
    }

    setSaved(true);
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('instructor.profile.title')}
        subtitle={t('instructor.profile.subtitle')}
        breadcrumbs={[
          { label: t('instructor.nav.dashboard'), to: '/instructor' },
          { label: t('instructor.nav.profile') },
        ]}
        action={
          profile.slug ? (
            <Link
              to={`/instructors/${profile.slug}`}
              className="ui-btn ui-btn--secondary ui-btn--sm"
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={15} aria-hidden="true" />
              <span>{isAr ? 'معاينة ملفي العام' : 'Preview Public Profile'}</span>
            </Link>
          ) : undefined
        }
      />

      <div className="details-layout">
        <Card className="details-stack" style={{ gap: 20 }}>
          {/* 1. Profile Photo Editor */}
          <div className="instructor-card__header" style={{ flexWrap: 'wrap', gap: 16 }}>
            <div
              className="instructor-avatar instructor-avatar--lg accent-badge--navy"
              style={avatarUrl ? { overflow: 'hidden', padding: 0 } : undefined}
              aria-hidden={!avatarUrl}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={profile.fullName[locale]}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                profile.initials
              )}
            </div>
            <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <h2 className="text-h2" style={{ margin: 0 }}>
                  {profile.fullName[locale]}
                </h2>
                <p className="text-small" style={{ margin: '2px 0 0', color: 'var(--text-secondary)' }}>
                  {profile.title[locale]}
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarFileChange}
                  style={{ display: 'none' }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={uploadingAvatar || !user}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {avatarUrl ? (
                    <Camera size={15} aria-hidden="true" />
                  ) : (
                    <Upload size={15} aria-hidden="true" />
                  )}
                  <span>
                    {uploadingAvatar
                      ? isAr
                        ? 'جاري رفع الصورة...'
                        : 'Uploading...'
                      : avatarUrl
                        ? isAr
                          ? 'تغيير الصورة الشخصية'
                          : 'Change Photo'
                        : isAr
                          ? 'رفع صورة شخصية'
                          : 'Upload Photo'}
                  </span>
                </Button>
                {avatarUrl ? (
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>{isAr ? 'إزالة الصورة' : 'Remove'}</span>
                  </Button>
                ) : null}
              </div>
              <p className="text-caption" style={{ margin: 0, color: 'var(--text-secondary)' }}>
                {isAr
                  ? 'صورة واضحة (JPG أو PNG أو WebP حتى 5 ميجابايت) — تُقص تلقائياً بشكل مربع احترافي.'
                  : 'Clear headshot (JPG, PNG, or WebP up to 5 MB) — auto-cropped to a clean square.'}
              </p>
            </div>
          </div>

          {avatarError ? (
            <Alert variant="error" title={isAr ? 'تعذر تحديث الصورة' : 'Photo Update Failed'}>
              {avatarError}
            </Alert>
          ) : null}

          {/* 2. Full Bilingual Profile Form */}
          <form onSubmit={handleSave} className="modal-form">
            <div className="grid-2">
              <Input
                label={isAr ? 'الاسم الكامل (بالعربية)' : 'Full Name (Arabic)'}
                value={fullNameAr}
                onChange={(e) => {
                  setFullNameAr(e.target.value);
                  setSaved(false);
                }}
              />
              <Input
                label={isAr ? 'الاسم الكامل (بالإنجليزية)' : 'Full Name (English)'}
                value={fullNameEn}
                dir="ltr"
                onChange={(e) => {
                  setFullNameEn(e.target.value);
                  setSaved(false);
                }}
              />
            </div>

            <div className="grid-2">
              <Input
                label={isAr ? 'المسمى الوظيفي / التخصص (عربي)' : 'Title / Specialty (Arabic)'}
                value={titleAr}
                onChange={(e) => {
                  setTitleAr(e.target.value);
                  setSaved(false);
                }}
              />
              <Input
                label={isAr ? 'المسمى الوظيفي / التخصص (إنجليزي)' : 'Title / Specialty (English)'}
                value={titleEn}
                dir="ltr"
                onChange={(e) => {
                  setTitleEn(e.target.value);
                  setSaved(false);
                }}
              />
            </div>

            <div className="grid-2">
              <Textarea
                label={isAr ? 'نبذة مختصرة (تظهر في بطاقة المدرب — عربي)' : 'Short Bio (Card Summary — Arabic)'}
                rows={2}
                value={shortBioAr}
                onChange={(e) => {
                  setShortBioAr(e.target.value);
                  setSaved(false);
                }}
              />
              <Textarea
                label={isAr ? 'نبذة مختصرة (إنجليزي)' : 'Short Bio (English)'}
                rows={2}
                dir="ltr"
                value={shortBioEn}
                onChange={(e) => {
                  setShortBioEn(e.target.value);
                  setSaved(false);
                }}
              />
            </div>

            <div className="grid-2">
              <Textarea
                label={isAr ? 'السيرة المهنية التفصيلية (عربي)' : 'Full Biography (Arabic)'}
                rows={4}
                value={bioAr}
                onChange={(e) => {
                  setBioAr(e.target.value);
                  setSaved(false);
                }}
              />
              <Textarea
                label={isAr ? 'السيرة المهنية التفصيلية (إنجليزي)' : 'Full Biography (English)'}
                rows={4}
                dir="ltr"
                value={bioEn}
                onChange={(e) => {
                  setBioEn(e.target.value);
                  setSaved(false);
                }}
              />
            </div>

            <Input
              label={isAr ? 'مجالات الخبرة (افصل بينها بفاصلة)' : 'Areas of Expertise (comma-separated)'}
              placeholder={isAr ? 'مثال: MATLAB, Control Systems, Robotics' : 'e.g., MATLAB, Control Systems, Robotics'}
              value={expertiseText}
              onChange={(e) => {
                setExpertiseText(e.target.value);
                setSaved(false);
              }}
            />

            <div className="grid-2">
              <Input
                label={isAr ? 'رابط LinkedIn (اختياري)' : 'LinkedIn URL (optional)'}
                placeholder="https://linkedin.com/in/..."
                value={linkedin}
                dir="ltr"
                error={linkedinError}
                onChange={(e) => {
                  setLinkedin(e.target.value);
                  if (linkedinError) setLinkedinError(undefined);
                  setSaved(false);
                }}
              />
              <Input
                label={t('instructor.profile.websiteLabel')}
                placeholder="https://..."
                value={website}
                dir="ltr"
                error={websiteError}
                onChange={(e) => {
                  setWebsite(e.target.value);
                  if (websiteError) setWebsiteError(undefined);
                  setSaved(false);
                }}
              />
            </div>

            <div>
              <Button type="submit" variant="primary" size="md" disabled={saving}>
                {saving
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : t('instructor.profile.saveBtn')}
              </Button>
            </div>

            {saveError ? (
              <Alert variant="error" title={isAr ? 'تعذر حفظ التعديلات' : 'Failed to Save Changes'}>
                {saveError}
              </Alert>
            ) : null}
            {saved ? <Alert variant="success" title={t('instructor.profile.savedSuccess')} /> : null}
          </form>
        </Card>

        <aside className="details-sidebar">
          <Card className="details-stack" style={{ gap: 12 }}>
            <h2 className="text-h3">{t('instructorProfile.expertiseTitle')}</h2>
            {parsedExpertise.length > 0 ? (
              <div className="instructor-card__tags">
                {parsedExpertise.map((item, idx) => (
                  <Badge key={idx} variant="teal">
                    {item[locale]}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-caption" style={{ color: 'var(--text-secondary)', margin: 0 }}>
                {isAr
                  ? 'أضف مجالات خبرتك مفصولة بفاصلة لتظهر على ملفك العام.'
                  : 'Add comma-separated expertise tags to display on your public profile.'}
              </p>
            )}
          </Card>

          <Card className="details-stack" style={{ gap: 8 }}>
            <h2 className="text-h3">{isAr ? 'البريد الإلكتروني للحساب' : 'Account Email'}</h2>
            <p className="text-small" style={{ color: 'var(--text-secondary)', margin: 0 }}>
              <bdi className="ltr-inline">{profile.email || user?.email || '—'}</bdi>
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}
