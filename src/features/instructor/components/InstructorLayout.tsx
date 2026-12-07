import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { useInstructorDemo } from '../context/InstructorDemoContext';
import { InstructorDemoBanner } from './InstructorDemoBanner';
import { InstructorDemoGuard } from './InstructorDemoGuard';
import { InstructorSidebar } from './InstructorSidebar';
import { InstructorTopbar } from './InstructorTopbar';

export function InstructorLayout() {
  const { t, locale } = useI18n();
  const { isHydratingInstructor } = useInstructorDemo();
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [mobileOpen]);

  return (
    <InstructorDemoGuard>
      <div className="student-shell">
        <a href="#instructor-main-content" className="skip-link">
          {t('a11y.skipToContent')}
        </a>

        <aside className="student-sidebar">
          <InstructorSidebar />
        </aside>

        {mobileOpen ? (
          <div
            className="student-drawer-backdrop"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) setMobileOpen(false);
            }}
          >
            <aside
              className="student-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-label={t('a11y.primaryNav')}
            >
              <InstructorSidebar showClose onNavigate={() => setMobileOpen(false)} />
            </aside>
          </div>
        ) : null}

        <div className="student-main-col">
          <InstructorTopbar
            isMobileNavOpen={mobileOpen}
            onOpenMobileNav={() => setMobileOpen(true)}
          />
          <InstructorDemoBanner />
          <main id="instructor-main-content" className="student-content">
            {isHydratingInstructor ? (
              <div
                className="details-stack"
                style={{
                  paddingBlock: 72,
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  gap: 12,
                }}
                role="status"
                aria-live="polite"
              >
                <Loader2
                  size={28}
                  style={{ color: 'var(--brand-blue)', animation: 'ui-spin 1s linear infinite' }}
                  aria-hidden="true"
                />
                <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
                  {locale === 'ar' ? 'جارٍ تحميل بيانات بوابة المدرب...' : 'Loading instructor portal...'}
                </p>
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    </InstructorDemoGuard>
  );
}
