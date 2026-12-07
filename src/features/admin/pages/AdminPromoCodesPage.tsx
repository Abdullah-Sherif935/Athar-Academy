import {
  Check,
  Copy,
  Edit3,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
} from '../../../components/ui';
import {
  fetchRealInstructors,
  type RealInstructorRecord,
} from '../../../services/instructorOnboardingService';
import {
  fetchAdminPromoCodes,
  toggleAdminPromoCode,
  upsertAdminPromoCode,
  type PromoCodeRecord,
  type PromoCodeScope,
} from '../../../services/promoCodeService';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';

type PromoStatusKey = 'active' | 'expired' | 'limit_reached' | 'inactive';
type FilterTab = 'all' | 'active' | 'inactive_or_expired';

function getPromoStatus(promo: PromoCodeRecord): PromoStatusKey {
  if (!promo.isActive) return 'inactive';
  if (promo.expiresAt && new Date(promo.expiresAt).getTime() <= Date.now()) return 'expired';
  if (promo.usedStudentsCount >= promo.maxUniqueStudents) return 'limit_reached';
  return 'active';
}

function generatePromoCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `ATHAR-${suffix}`;
}

function toDatetimeLocalValue(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function addDaysDatetimeLocal(days: number): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  target.setHours(23, 59, 0, 0);
  return toDatetimeLocalValue(target);
}

function formatExpiryDate(iso: string, locale: 'ar' | 'en'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

const DURATION_PRESETS = [
  { days: 7, ar: '7 أيام', en: '7 days' },
  { days: 14, ar: '14 يوماً', en: '14 days' },
  { days: 30, ar: '30 يوماً', en: '30 days' },
  { days: 90, ar: '90 يوماً', en: '90 days' },
];

export function AdminPromoCodesPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const isAr = locale === 'ar';

  const [promoCodes, setPromoCodes] = useState<PromoCodeRecord[]>([]);
  const [instructors, setInstructors] = useState<RealInstructorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');

  // Create/Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [discountPercent, setDiscountPercent] = useState('20');
  const [assignedInstructorId, setAssignedInstructorId] = useState('');
  const [scope, setScope] = useState<PromoCodeScope>('all_courses');
  const [maxUniqueStudents, setMaxUniqueStudents] = useState('50');
  const [maxCoursesPerStudent, setMaxCoursesPerStudent] = useState('1');
  const [expiresAtLocal, setExpiresAtLocal] = useState(() => addDaysDatetimeLocal(30));
  const [descriptionAr, setDescriptionAr] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [promosRes, instRes] = await Promise.all([
      fetchAdminPromoCodes(),
      fetchRealInstructors(),
    ]);
    if (promosRes.error) {
      setLoadError(promosRes.error);
    } else {
      setPromoCodes(promosRes.promoCodes);
    }
    if (!instRes.error) {
      setInstructors(instRes.instructors);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (user) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [loadData, user]);

  const stats = useMemo(() => {
    const total = promoCodes.length;
    const active = promoCodes.filter((p) => getPromoStatus(p) === 'active').length;
    const uniqueStudents = promoCodes.reduce((sum, p) => sum + p.usedStudentsCount, 0);
    const totalRedemptions = promoCodes.reduce((sum, p) => sum + p.totalRedemptions, 0);
    return { total, active, uniqueStudents, totalRedemptions };
  }, [promoCodes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return promoCodes.filter((promo) => {
      const status = getPromoStatus(promo);
      if (filterTab === 'active' && status !== 'active') return false;
      if (filterTab === 'inactive_or_expired' && status === 'active') return false;
      if (!q) return true;
      return (
        promo.code.toLowerCase().includes(q) ||
        promo.descriptionAr.toLowerCase().includes(q) ||
        promo.descriptionEn.toLowerCase().includes(q) ||
        (promo.assignedInstructorName?.ar.toLowerCase().includes(q) ?? false) ||
        (promo.assignedInstructorName?.en.toLowerCase().includes(q) ?? false) ||
        (promo.assignedInstructorEmail?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [filterTab, promoCodes, query]);

  const openCreateModal = () => {
    setEditingId(null);
    setCode(generatePromoCode());
    setDiscountPercent('20');
    setAssignedInstructorId('');
    setScope('all_courses');
    setMaxUniqueStudents('50');
    setMaxCoursesPerStudent('1');
    setExpiresAtLocal(addDaysDatetimeLocal(30));
    setDescriptionAr('');
    setDescriptionEn('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (promo: PromoCodeRecord) => {
    setEditingId(promo.id);
    setCode(promo.code);
    setDiscountPercent(String(promo.discountPercent));
    setAssignedInstructorId(promo.assignedInstructorId ?? '');
    setScope(promo.assignedInstructorId ? promo.scope : 'all_courses');
    setMaxUniqueStudents(String(promo.maxUniqueStudents));
    setMaxCoursesPerStudent(String(promo.maxCoursesPerStudent));
    setExpiresAtLocal(toDatetimeLocalValue(promo.expiresAt));
    setDescriptionAr(promo.descriptionAr);
    setDescriptionEn(promo.descriptionEn);
    setIsActive(promo.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleCopyCode = async (promo: PromoCodeRecord) => {
    try {
      await navigator.clipboard.writeText(promo.code);
      setCopiedId(promo.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === promo.id ? null : prev));
      }, 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const handleToggleActive = async (promo: PromoCodeRecord) => {
    setActionBusyId(promo.id);
    setLoadError(null);
    const nextActive = !promo.isActive;
    const res = await toggleAdminPromoCode(promo.id, nextActive);
    setActionBusyId(null);
    if (!res.ok) {
      setLoadError(
        res.error ??
          (isAr ? 'تعذر تحديث حالة البرومو كود.' : 'Failed to update promo code status.'),
      );
      return;
    }
    setBannerMessage(
      nextActive
        ? isAr
          ? `تم تفعيل الكود ${promo.code}.`
          : `Promo code ${promo.code} activated.`
        : isAr
          ? `تم إيقاف الكود ${promo.code}.`
          : `Promo code ${promo.code} disabled.`,
    );
    await loadData();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedCode = code.trim().toUpperCase();
    const parsedDiscount = Number(discountPercent);
    const parsedMaxStudents = Number(maxUniqueStudents);
    const parsedMaxCourses = Number(maxCoursesPerStudent);
    const parsedExpiresDate = new Date(expiresAtLocal);

    if (!normalizedCode || normalizedCode.length < 3) {
      setFormError(
        isAr
          ? 'يرجى إدخال كود خصم صالح (3 أحرف على الأقل).'
          : 'Please enter a valid promo code (at least 3 characters).',
      );
      return;
    }
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 1 || parsedDiscount > 100) {
      setFormError(
        isAr
          ? 'نسبة الخصم يجب أن تكون بين 1% و 100%.'
          : 'Discount percentage must be between 1% and 100%.',
      );
      return;
    }
    if (!Number.isInteger(parsedMaxStudents) || parsedMaxStudents < 1) {
      setFormError(
        isAr
          ? 'الحد الأقصى للطلاب يجب أن يكون عدداً صحيحاً أكبر من 0.'
          : 'Max unique students must be a whole number greater than 0.',
      );
      return;
    }
    if (!Number.isInteger(parsedMaxCourses) || parsedMaxCourses < 1) {
      setFormError(
        isAr
          ? 'الحد الأقصى للدورات لكل طالب يجب أن يكون عدداً صحيحاً أكبر من 0.'
          : 'Max courses per student must be a whole number greater than 0.',
      );
      return;
    }
    if (!expiresAtLocal || Number.isNaN(parsedExpiresDate.getTime())) {
      setFormError(
        isAr ? 'يرجى تحديد تاريخ انتهاء صلاحية صحيح.' : 'Please select a valid expiration date.',
      );
      return;
    }

    const effectiveScope: PromoCodeScope = assignedInstructorId ? scope : 'all_courses';

    setSubmitting(true);
    const res = await upsertAdminPromoCode({
      id: editingId,
      code: normalizedCode,
      discountPercent: parsedDiscount,
      assignedInstructorId: assignedInstructorId || null,
      scope: effectiveScope,
      maxUniqueStudents: parsedMaxStudents,
      maxCoursesPerStudent: parsedMaxCourses,
      expiresAt: parsedExpiresDate.toISOString(),
      descriptionAr: descriptionAr.trim(),
      descriptionEn: descriptionEn.trim(),
      isActive,
    });
    setSubmitting(false);

    if (res.error || !res.promoCode) {
      setFormError(
        res.error ??
          (isAr ? 'تعذر حفظ البرومو كود. يرجى المحاولة مجدداً.' : 'Failed to save promo code.'),
      );
      return;
    }

    setModalOpen(false);
    setBannerMessage(
      editingId
        ? isAr
          ? `تم تحديث البرومو كود ${res.promoCode.code} بنجاح.`
          : `Promo code ${res.promoCode.code} updated successfully.`
        : isAr
          ? `تم إنشاء البرومو كود ${res.promoCode.code} بنجاح.`
          : `Promo code ${res.promoCode.code} created successfully.`,
    );
    await loadData();
  };

  const renderStatusBadge = (status: PromoStatusKey) => {
    switch (status) {
      case 'active':
        return <Badge variant="success">{isAr ? 'نشط' : 'Active'}</Badge>;
      case 'expired':
        return <Badge variant="warning">{isAr ? 'منتهي الصلاحية' : 'Expired'}</Badge>;
      case 'limit_reached':
        return <Badge variant="orange">{isAr ? 'مكتمل الحد' : 'Limit Reached'}</Badge>;
      case 'inactive':
        return <Badge variant="neutral">{isAr ? 'موقوف' : 'Inactive'}</Badge>;
    }
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={isAr ? 'أكواد الخصم (البرومو كود)' : 'Promo Codes'}
        subtitle={
          isAr
            ? 'إنشاء وإدارة أكواد الخصم للحملات التسويقية وتخصيصها للمحاضرين مع متابعة حدود الاستخدام والصلاحية.'
            : 'Create and manage promotional discount codes, assign them to instructors, and track redemption limits.'
        }
        breadcrumbs={[
          { label: t('admin.nav.overview'), to: '/admin' },
          { label: isAr ? 'أكواد الخصم' : 'Promo Codes' },
        ]}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw size={15} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
            </Button>
            <Button variant="primary" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />{' '}
              {isAr ? 'إنشاء برومو كود جديد' : 'Create Promo Code'}
            </Button>
          </div>
        }
      />

      {bannerMessage ? (
        <Alert variant="success" title={bannerMessage} />
      ) : null}

      {loadError ? (
        <Alert variant="error" title={isAr ? 'تعذر تحميل أكواد الخصم' : 'Failed to load promo codes'}>
          {loadError}
        </Alert>
      ) : null}

      {/* KPI Summary Cards */}
      <div className="admin-stats-grid">
        <Card className="student-stat-card">
          <span className="student-stat-card__label">
            {isAr ? 'إجمالي الأكواد' : 'Total Codes'}
          </span>
          <div className="student-stat-card__value">{stats.total}</div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">
            {isAr ? 'الأكواد النشطة' : 'Active Codes'}
          </span>
          <div className="student-stat-card__value" style={{ color: 'var(--success)' }}>
            {stats.active}
          </div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">
            {isAr ? 'الطلاب المستفيدون' : 'Unique Students Benefited'}
          </span>
          <div className="student-stat-card__value" style={{ color: 'var(--brand-blue-text)' }}>
            {stats.uniqueStudents}
          </div>
        </Card>
        <Card className="student-stat-card">
          <span className="student-stat-card__label">
            {isAr ? 'إجمالي مرات الاستخدام' : 'Total Redemptions'}
          </span>
          <div className="student-stat-card__value" style={{ color: 'var(--brand-teal-text)' }}>
            {stats.totalRedemptions}
          </div>
        </Card>
      </div>

      {/* Filter Tabs + Search */}
      <Card>
        <div
          className="admin-filter-bar"
          style={{ alignItems: 'center', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist">
            {(
              [
                { id: 'all', ar: 'الكل', en: 'All', count: stats.total },
                { id: 'active', ar: 'نشط', en: 'Active', count: stats.active },
                {
                  id: 'inactive_or_expired',
                  ar: 'منتهي أو موقوف',
                  en: 'Expired or Inactive',
                  count: stats.total - stats.active,
                },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                role="tab"
                aria-selected={filterTab === tab.id}
                size="sm"
                variant={filterTab === tab.id ? 'primary' : 'secondary'}
                onClick={() => setFilterTab(tab.id)}
              >
                {isAr ? tab.ar : tab.en} ({tab.count})
              </Button>
            ))}
          </div>

          <div style={{ flex: '1 1 260px', maxWidth: 360, position: 'relative' }}>
            <Input
              aria-label={isAr ? 'بحث في أكواد الخصم' : 'Search promo codes'}
              placeholder={
                isAr
                  ? 'ابحث بالكود أو اسم المحاضر أو الوصف...'
                  : 'Search by code, instructor, or campaign...'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
      </Card>

      {/* Promo Codes Table */}
      {loading ? (
        <Card>
          <p className="text-small" style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
            {isAr ? 'جاري تحميل أكواد الخصم...' : 'Loading promo codes...'}
          </p>
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={query.trim() ? <Search size={24} /> : <Ticket size={24} />}
          title={
            query.trim()
              ? isAr
                ? 'لا توجد نتائج مطابقة للبحث'
                : 'No matching promo codes'
              : isAr
                ? 'لا توجد أكواد خصم بعد'
                : 'No promo codes yet'
          }
          description={
            isAr
              ? 'أنشئ أول برومو كود للمنصة أو لأحد المحاضرين لبدء الحملات الترويجية.'
              : 'Create your first platform-wide or instructor-assigned promo code to launch campaigns.'
          }
          action={
            <Button variant="primary" onClick={openCreateModal}>
              <Plus size={15} aria-hidden="true" />{' '}
              {isAr ? 'إنشاء برومو كود جديد' : 'Create Promo Code'}
            </Button>
          }
        />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>{isAr ? 'الكود' : 'Code'}</th>
                <th>{isAr ? 'الخصم' : 'Discount'}</th>
                <th>{isAr ? 'المحاضر والنطاق' : 'Instructor & Scope'}</th>
                <th>{isAr ? 'الطلاب المستفيدون' : 'Unique Students'}</th>
                <th>{isAr ? 'دورات/طالب' : 'Max Courses/Student'}</th>
                <th>{isAr ? 'تاريخ الانتهاء والحالة' : 'Expiry & Status'}</th>
                <th>{t('admin.common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((promo) => {
                const status = getPromoStatus(promo);
                const usagePct = Math.min(
                  100,
                  Math.round(
                    (promo.usedStudentsCount / Math.max(1, promo.maxUniqueStudents)) * 100,
                  ),
                );
                const isCopied = copiedId === promo.id;
                const isBusy = actionBusyId === promo.id;
                const desc = isAr
                  ? promo.descriptionAr || promo.descriptionEn
                  : promo.descriptionEn || promo.descriptionAr;

                return (
                  <tr key={promo.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <code
                          dir="ltr"
                          style={{
                            fontWeight: 800,
                            fontSize: '0.92rem',
                            letterSpacing: '0.04em',
                            padding: '4px 10px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--surface-subtle)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {promo.code}
                        </code>
                        <Button
                          size="sm"
                          variant="tertiary"
                          onClick={() => void handleCopyCode(promo)}
                          aria-label={isAr ? `نسخ الكود ${promo.code}` : `Copy code ${promo.code}`}
                        >
                          {isCopied ? (
                            <>
                              <Check size={14} style={{ color: 'var(--success)' }} aria-hidden="true" />
                              <span style={{ color: 'var(--success)' }}>
                                {isAr ? 'تم النسخ' : 'Copied'}
                              </span>
                            </>
                          ) : (
                            <>
                              <Copy size={14} aria-hidden="true" />
                              <span>{isAr ? 'نسخ' : 'Copy'}</span>
                            </>
                          )}
                        </Button>
                      </div>
                      {desc ? (
                        <div
                          className="text-caption"
                          style={{ color: 'var(--text-secondary)', marginBlockStart: 4, maxWidth: 260 }}
                        >
                          {desc}
                        </div>
                      ) : null}
                    </td>

                    <td>
                      <Badge variant="teal">-{promo.discountPercent}%</Badge>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <strong className="text-small">
                          {promo.assignedInstructorName
                            ? promo.assignedInstructorName[locale]
                            : isAr
                              ? 'عام لكل المنصة'
                              : 'All Platform'}
                        </strong>
                        <div>
                          <Badge variant={promo.scope === 'instructor_courses' ? 'brand' : 'neutral'}>
                            {promo.scope === 'instructor_courses'
                              ? isAr
                                ? 'دورات المحاضر فقط'
                                : 'Instructor Courses'
                              : isAr
                                ? 'كل الدورات'
                                : 'All Courses'}
                          </Badge>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div style={{ minWidth: 140, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: '0.82rem',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                            <Users size={13} aria-hidden="true" />
                            <bdi className="ltr-inline">
                              {promo.usedStudentsCount} / {promo.maxUniqueStudents}
                            </bdi>
                          </span>
                          <span className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                            {usagePct}%
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: 6,
                            borderRadius: 'var(--radius-full)',
                            background: 'var(--surface-subtle)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${usagePct}%`,
                              height: '100%',
                              borderRadius: 'var(--radius-full)',
                              background:
                                usagePct >= 100
                                  ? 'var(--brand-orange)'
                                  : 'var(--brand-teal)',
                              transition: 'width 0.25s ease',
                            }}
                          />
                        </div>
                      </div>
                    </td>

                    <td>
                      <Badge variant="neutral">
                        {promo.maxCoursesPerStudent}{' '}
                        {isAr
                          ? promo.maxCoursesPerStudent === 1
                            ? 'دورة'
                            : 'دورات'
                          : promo.maxCoursesPerStudent === 1
                            ? 'course'
                            : 'courses'}
                      </Badge>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div>{renderStatusBadge(status)}</div>
                        <span className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                          {formatExpiryDate(promo.expiresAt, locale)}
                        </span>
                      </div>
                    </td>

                    <td>
                      <div className="admin-table__actions">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditModal(promo)}
                          disabled={isBusy}
                        >
                          <Edit3 size={14} aria-hidden="true" />{' '}
                          {isAr ? 'تعديل' : 'Edit'}
                        </Button>
                        <Button
                          size="sm"
                          variant={promo.isActive ? 'destructive' : 'primary'}
                          onClick={() => void handleToggleActive(promo)}
                          disabled={isBusy}
                        >
                          <Power size={14} aria-hidden="true" />{' '}
                          {promo.isActive
                            ? isAr
                              ? 'إيقاف'
                              : 'Disable'
                            : isAr
                              ? 'تفعيل'
                              : 'Enable'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Promo Code Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => {
          if (!submitting) setModalOpen(false);
        }}
        size="lg"
        title={
          editingId
            ? isAr
              ? 'تعديل البرومو كود'
              : 'Edit Promo Code'
            : isAr
              ? 'إنشاء برومو كود جديد'
              : 'Create New Promo Code'
        }
        description={
          isAr
            ? 'اضبط نسبة الخصم، المحاضر المستهدف، حدود الاستخدام، وفترة صلاحية الكود.'
            : 'Configure discount percentage, assigned instructor, usage limits, and validity window.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              {t('admin.common.cancel')}
            </Button>
            <Button
              type="submit"
              form="promo-code-form"
              variant="primary"
              isLoading={submitting}
              disabled={submitting}
            >
              {editingId
                ? isAr
                  ? 'حفظ التعديلات'
                  : 'Save Changes'
                : isAr
                  ? 'إنشاء الكود'
                  : 'Create Promo Code'}
            </Button>
          </>
        }
      >
        <form id="promo-code-form" onSubmit={(e) => void handleSubmit(e)} className="details-stack" style={{ gap: 16 }}>
          {formError ? <Alert variant="error" title={formError} /> : null}

          <div className="grid-2" style={{ alignItems: 'end' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <Input
                  label={isAr ? 'البرومو كود' : 'Promo Code'}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="ATHAR-XXXXXX"
                  dir="ltr"
                  required
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCode(generatePromoCode())}
                style={{ height: 42 }}
              >
                <Sparkles size={15} aria-hidden="true" />{' '}
                {isAr ? 'توليد تلقائي' : 'Auto-Generate'}
              </Button>
            </div>

            <Input
              label={isAr ? 'نسبة الخصم (%)' : 'Discount Percentage (%)'}
              type="number"
              min={1}
              max={100}
              step={1}
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
              helperText={isAr ? 'من 1% إلى 100%' : 'From 1% to 100%'}
              required
            />
          </div>

          <div className="grid-2">
            <Select
              label={isAr ? 'المحاضر المُخصّص له الكود' : 'Assigned Instructor'}
              value={assignedInstructorId}
              onChange={(e) => {
                const nextId = e.target.value;
                setAssignedInstructorId(nextId);
                if (!nextId) {
                  setScope('all_courses');
                }
              }}
            >
              <option value="">
                {isAr
                  ? '— عام لكل المنصة (بدون محاضر محدد) —'
                  : '— All Platform (No specific instructor) —'}
              </option>
              {instructors.map((inst) => (
                <option key={inst.userId} value={inst.userId}>
                  {inst.fullName[locale]} ({inst.email})
                </option>
              ))}
            </Select>

            <Select
              label={isAr ? 'نطاق صلاحية الكود' : 'Discount Scope'}
              value={assignedInstructorId ? scope : 'all_courses'}
              onChange={(e) => setScope(e.target.value as PromoCodeScope)}
            >
              <option value="all_courses">
                {isAr ? 'صالح لكل دورات المنصة' : 'Valid for all platform courses'}
              </option>
              <option value="instructor_courses" disabled={!assignedInstructorId}>
                {isAr
                  ? 'صالح لدورات هذا المحاضر فقط'
                  : "Valid for this instructor's courses only"}
              </option>
            </Select>
          </div>

          <div className="grid-2">
            <Input
              label={isAr ? 'الحد الأقصى للطلاب المستفيدين' : 'Max Unique Students'}
              type="number"
              min={1}
              step={1}
              value={maxUniqueStudents}
              onChange={(e) => setMaxUniqueStudents(e.target.value)}
              helperText={
                isAr
                  ? 'إجمالي عدد الطلاب الفريدين المسموح لهم باستخدام الكود'
                  : 'Total number of unique students allowed to redeem this code'
              }
              required
            />
            <Input
              label={isAr ? 'الحد الأقصى للدورات لكل طالب' : 'Max Courses per Student'}
              type="number"
              min={1}
              step={1}
              value={maxCoursesPerStudent}
              onChange={(e) => setMaxCoursesPerStudent(e.target.value)}
              helperText={
                isAr
                  ? 'عدد الدورات التي يمكن للطالب الواحد استخدام الكود عليها'
                  : 'How many courses a single student can apply this code to'
              }
              required
            />
          </div>

          <div className="details-stack" style={{ gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span className="text-small" style={{ fontWeight: 600 }}>
                {isAr ? 'مدة صلاحية سريعة:' : 'Quick duration presets:'}
              </span>
              {DURATION_PRESETS.map((preset) => (
                <Button
                  key={preset.days}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setExpiresAtLocal(addDaysDatetimeLocal(preset.days))}
                >
                  {isAr ? preset.ar : preset.en}
                </Button>
              ))}
            </div>
            <Input
              label={isAr ? 'تاريخ ووقت انتهاء الصلاحية' : 'Expiration Date & Time'}
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(e) => setExpiresAtLocal(e.target.value)}
              required
            />
          </div>

          <div className="grid-2">
            <Textarea
              label={isAr ? 'وصف الحملة (عربي - اختياري)' : 'Campaign Description (Arabic - Optional)'}
              rows={2}
              value={descriptionAr}
              onChange={(e) => setDescriptionAr(e.target.value)}
              placeholder={isAr ? 'مثال: حملة إعلانات رمضان' : 'e.g., Ramadan ad campaign'}
            />
            <Textarea
              label={isAr ? 'وصف الحملة (إنجليزي - اختياري)' : 'Campaign Description (English - Optional)'}
              rows={2}
              value={descriptionEn}
              onChange={(e) => setDescriptionEn(e.target.value)}
              placeholder="e.g., Spring launch campaign"
              dir="ltr"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
