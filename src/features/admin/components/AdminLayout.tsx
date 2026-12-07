import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { AdminDemoBanner } from './AdminDemoBanner';
import { AdminDemoGuard } from './AdminDemoGuard';
import { AdminSidebar } from './AdminSidebar';
import { AdminTopbar } from './AdminTopbar';

export function AdminLayout() {
  const { t, locale } = useI18n();
  const { isHydratingLiveData } = usePlatformDemo();
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  return (
    <AdminDemoGuard>
      <div className="student-shell">
        <a href="#admin-main-content" className="skip-link">
          {t('a11y.skipToContent')}
        </a>

        <aside className="student-sidebar">
          <AdminSidebar />
        </aside>

        {mobileOpen ? (
          <div
            className="student-drawer-backdrop"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) setMobileOpen(false);
            }}
          >
            <aside className="student-drawer-panel">
              <AdminSidebar showClose onNavigate={() => setMobileOpen(false)} />
            </aside>
          </div>
        ) : null}

        <div className="student-main-col">
          <AdminTopbar onOpenMobileNav={() => setMobileOpen(true)} />
          <AdminDemoBanner />
          <main id="admin-main-content" className="student-content">
            {isHydratingLiveData ? (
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
                  {locale === 'ar' ? 'جارٍ تحميل بيانات لوحة الإدارة...' : 'Loading admin portal...'}
                </p>
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    </AdminDemoGuard>
  );
}
