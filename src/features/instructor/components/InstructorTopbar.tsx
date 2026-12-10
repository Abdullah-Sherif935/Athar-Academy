import { Mail, Menu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { LanguageSwitcher } from '../../../components/brand/LanguageSwitcher';
import { ThemeSwitcher } from '../../../components/brand/ThemeSwitcher';
import { Badge } from '../../../components/ui';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorTopbar({
  onOpenMobileNav,
  isMobileNavOpen = false,
}: {
  onOpenMobileNav: () => void;
  isMobileNavOpen?: boolean;
}) {
  const { t, locale } = useI18n();
  const { user, profile: authProfile } = useAuth();
  const { profile, conversations } = useInstructorDemo();
  const unreadMsgs = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  const displayName = user
    ? (locale === 'ar' ? authProfile?.full_name_ar : authProfile?.full_name_en) ||
      authProfile?.full_name_en ||
      authProfile?.full_name_ar ||
      user.email ||
      profile.fullName[locale]
    : profile.fullName[locale];
  const displayInitials = user ? authProfile?.initials || profile.initials : profile.initials;
  const displayAvatarUrl = user ? authProfile?.avatar_url || profile.avatarUrl || null : profile.avatarUrl || null;

  return (
    <header className="student-topbar">
      <div className="student-topbar__left">
        <button
          type="button"
          className="mobile-menu-btn student-mobile-trigger"
          onClick={onOpenMobileNav}
          aria-expanded={isMobileNavOpen}
          aria-label={t('a11y.openMenu')}
        >
          <Menu size={20} aria-hidden="true" />
        </button>
        <Badge variant="teal">{t('instructor.portalName')}</Badge>
      </div>

      <div className="student-topbar__right">
        <LanguageSwitcher />
        <ThemeSwitcher />
        <Link
          to="/instructor/messages"
          className="mobile-menu-btn"
          style={{ position: 'relative', width: 40, height: 40 }}
          aria-label={t('instructor.nav.messages')}
        >
          <Mail size={18} aria-hidden="true" />
          {unreadMsgs > 0 ? (
            <span
              style={{
                position: 'absolute',
                insetBlockStart: -4,
                insetInlineEnd: -4,
                minWidth: 18,
                height: 18,
                paddingInline: 4,
                borderRadius: '9999px',
                background: 'var(--brand-blue)',
                color: 'var(--text-on-brand)',
                fontSize: '0.7rem',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {unreadMsgs}
            </span>
          ) : null}
        </Link>
        <Link
          to="/instructor/profile"
          className="student-avatar-pill"
          aria-label={`${t('instructor.nav.profile')}: ${displayName}`}
        >
          <span
            className="student-avatar-pill__circle"
            style={displayAvatarUrl ? { overflow: 'hidden', padding: 0 } : undefined}
            aria-hidden="true"
          >
            {displayAvatarUrl ? (
              <img
                src={displayAvatarUrl}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            ) : (
              displayInitials
            )}
          </span>
          <span className="student-avatar-pill__name">{displayName}</span>
        </Link>
      </div>
    </header>
  );
}
