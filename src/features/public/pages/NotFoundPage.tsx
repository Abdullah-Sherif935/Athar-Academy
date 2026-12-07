import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Badge } from '../../../components/ui';

export function NotFoundPage() {
  const { t } = useI18n();

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 640 }}>
        <div className="ui-empty">
          <div className="ui-empty__icon" aria-hidden="true">
            <Compass size={26} />
          </div>
          <Badge variant="brand">{t('notFound.code')}</Badge>
          <h1 className="text-h1">{t('notFound.title')}</h1>
          <p className="text-small" style={{ maxWidth: '42ch' }}>
            {t('notFound.description')}
          </p>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              justifyContent: 'center',
              marginBlockStart: 8,
            }}
          >
            <Link to="/" className="ui-btn ui-btn--primary ui-btn--md">
              {t('common.backToHome')}
            </Link>
            <Link to="/courses" className="ui-btn ui-btn--secondary ui-btn--md">
              {t('common.backToCourses')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
