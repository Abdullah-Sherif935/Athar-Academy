import { Link } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Badge } from '../../../components/ui';
import type { DemoStudentProfile } from '../../../data/mock/student';

export function StudentWelcomeCard({
  profile,
  overallPercent,
}: {
  profile: DemoStudentProfile;
  overallPercent: number;
}) {
  const { t, locale } = useI18n();
  const { user } = useAuth();

  return (
    <div className="welcome-card">
      <div className="welcome-card__intro">
        <div
          className="instructor-avatar accent-badge--teal welcome-card__avatar"
          aria-hidden="true"
        >
          {profile.initials}
        </div>
        <div className="welcome-card__copy">
          {!user ? <Badge variant="teal">{t('common.demoBadge')}</Badge> : null}
          <h1 className="text-h1 welcome-card__title">
            {t('student.dashboard.welcome', { name: profile.fullName[locale] })}
          </h1>
          <p className="text-small welcome-card__subtitle">
            {t('student.dashboard.subtitle')}
          </p>
        </div>
      </div>

      <div className="welcome-card__actions">
        <div className="welcome-card__progress">
          <div className="welcome-card__percent ltr-inline">
            {overallPercent}%
          </div>
          <div className="welcome-card__progress-label">
            {t('student.dashboard.overallProgress')}
          </div>
        </div>
        <Link to="/student/my-learning" className="ui-btn ui-btn--primary ui-btn--md welcome-card__cta">
          {t('student.nav.myLearning')}
        </Link>
      </div>
    </div>
  );
}
