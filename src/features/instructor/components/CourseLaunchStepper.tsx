import { CheckCircle2 } from 'lucide-react';
import { useI18n } from '../../../app/providers/I18nProvider';

export function CourseLaunchStepper({ activeStep }: { activeStep: 1 | 2 | 3 }) {
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const steps: Array<{ num: 1 | 2 | 3; title: string; subtitle: string }> = [
    {
      num: 1,
      title: isAr ? 'بيانات الدورة والتسعير' : 'Course Info & Pricing',
      subtitle: isAr ? 'العنوان، التخصص، والسعر' : 'Title, discipline & pricing',
    },
    {
      num: 2,
      title: isAr ? 'بناء وترتيب المنهج' : 'Build & Order Curriculum',
      subtitle: isAr ? 'الوحدات، الدروس، الفيديوهات والملفات' : 'Modules, lessons, videos & files',
    },
    {
      num: 3,
      title: isAr ? 'اعتماد الإدارة والنشر' : 'Admin Review & Publish',
      subtitle: isAr ? 'إشعار المشرف العام للموافقة' : 'Notify Super Admin for approval',
    },
  ];

  return (
    <div
      role="list"
      aria-label={isAr ? 'مراحل إنشاء ونشر الدورة' : 'Course creation steps'}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: 10,
      }}
    >
      {steps.map((step) => {
        const isDone = step.num < activeStep;
        const isActive = step.num === activeStep;
        return (
          <div
            key={step.num}
            role="listitem"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              border: isActive
                ? '1.5px solid var(--brand-blue)'
                : isDone
                  ? '1px solid var(--brand-teal)'
                  : '1px solid var(--border)',
              background: isActive
                ? 'var(--brand-blue-soft)'
                : isDone
                  ? 'rgba(22, 184, 166, 0.08)'
                  : 'var(--surface)',
            }}
          >
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: '999px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.82rem',
                flexShrink: 0,
                background: isDone
                  ? 'var(--brand-teal)'
                  : isActive
                    ? 'var(--brand-blue)'
                    : 'var(--surface-subtle)',
                color: isDone || isActive ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {isDone ? <CheckCircle2 size={16} aria-hidden="true" /> : step.num}
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                className="text-small"
                style={{
                  fontWeight: 700,
                  color: isActive ? 'var(--brand-blue)' : 'var(--text-primary)',
                }}
              >
                {step.title}
              </div>
              <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                {step.subtitle}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
