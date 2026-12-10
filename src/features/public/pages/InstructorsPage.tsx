import { Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { InstructorCard, SearchBar } from '../../../components/shared';
import { Badge, Button, EmptyState } from '../../../components/ui';

export function InstructorsPage() {
  const { t, locale } = useI18n();
  const { instructors: platformInstructors } = usePlatformDemo();
  const [query, setQuery] = useState('');

  const activeInstructors = useMemo(
    () => platformInstructors.filter((i) => i.status === 'active'),
    [platformInstructors],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeInstructors;
    return activeInstructors.filter(
      (i) =>
        i.name[locale].toLowerCase().includes(q) ||
        i.name.ar.toLowerCase().includes(q) ||
        i.name.en.toLowerCase().includes(q) ||
        i.title[locale].toLowerCase().includes(q) ||
        i.shortBio[locale].toLowerCase().includes(q),
    );
  }, [activeInstructors, locale, query]);

  return (
    <>
      <section className="page-banner">
        <div className="container">
          <div className="page-banner__inner">
            <nav className="breadcrumb" aria-label={t('a11y.breadcrumb')}>
              <Link to="/">{t('nav.home')}</Link>
              <span aria-hidden="true">/</span>
              <span>{t('nav.instructors')}</span>
            </nav>
            <div className="section-header__meta">
              <Badge variant="brand">{t('instructorsPage.eyebrow')}</Badge>
            </div>
            <h1 className="text-display">{t('instructorsPage.title')}</h1>
            <p className="hero__subtitle">{t('instructorsPage.description')}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          {activeInstructors.length > 0 ? (
            <div className="filter-toolbar" style={{ marginBlockEnd: 24 }}>
              <SearchBar
                value={query}
                onChange={setQuery}
                placeholder={
                  locale === 'ar'
                    ? 'ابحث عن مدرب بالاسم أو التخصص...'
                    : 'Search instructors by name or specialty...'
                }
              />
            </div>
          ) : null}

          {filtered.length > 0 ? (
            <div className="grid-2">
              {filtered.map((instructor) => (
                <InstructorCard key={instructor.slug} instructor={instructor} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Users size={24} />}
              title={
                locale === 'ar' ? 'لا يوجد مدربون مطابقون حالياً' : 'No matching instructors found'
              }
              description={
                query
                  ? locale === 'ar'
                    ? 'جرّب تعديل كلمات البحث لعرض جميع المدربين.'
                    : 'Try adjusting your search query to see all instructors.'
                  : locale === 'ar'
                    ? 'سيظهر هنا المدربون المعتمدون في الأكاديمية فور تفعيل حساباتهم.'
                    : 'Approved academy instructors will appear here once active.'
              }
              action={
                query ? (
                  <Button variant="secondary" onClick={() => setQuery('')}>
                    {t('common.resetFilters')}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </section>
    </>
  );
}
