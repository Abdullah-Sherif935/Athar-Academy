import { Lock, MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { Badge, Card, EmptyState } from '../../../components/ui';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function CommunityListPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const { courses } = usePlatformDemo();
  const { enrolledCourses, communities, posts } = useStudentDemo();

  const enrolledItems = enrolledCourses
    .map((rec) => {
      const course = courses.find((c) => c.slug === rec.courseSlug);
      if (!course) return null;
      const community = communities.find((cm) => cm.courseSlug === course.slug && cm.isActive);
      return { course, community };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('student.community.title')}
        subtitle={
          isAr
            ? 'المجتمعات التي أنشأها محاضرو دوراتك المسجّل بها — اطرح أسئلتك وتفاعل مع زملائك.'
            : 'Course communities created by your instructors — ask questions and collaborate with peers.'
        }
        breadcrumbs={[
          { label: t('student.nav.dashboard'), to: '/student' },
          { label: t('student.nav.community') },
        ]}
      />

      {enrolledItems.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={24} />}
          title={isAr ? 'لا توجد مجتمعات متاحة حالياً' : 'No Communities Available Yet'}
          description={
            isAr
              ? 'ستظهر هنا مجتمعات الدورات التي تشترك بها فور إنشائها من قِبل المحاضر.'
              : 'Communities for your enrolled courses will appear here once created by your instructor.'
          }
          action={
            <Link to="/student/explore-courses" className="ui-btn ui-btn--primary ui-btn--md">
              {t('student.nav.exploreCourses')}
            </Link>
          }
        />
      ) : (
        <div className="grid-2">
          {enrolledItems.map(({ course, community }) => {
            const coursePosts = posts.filter((p) => p.courseSlug === course.slug);
            const latest = coursePosts[0];
            const announcementsCount = coursePosts.filter((p) => p.isAnnouncement).length;

            if (!community) {
              return (
                <Card key={course.slug} className="feature-card" style={{ gap: 12, opacity: 0.85 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div className="feature-card__icon" aria-hidden="true">
                      <Lock size={19} />
                    </div>
                    <Badge variant="neutral">
                      {isAr ? 'بانتظار إنشاء المحاضر' : 'Not Created by Instructor'}
                    </Badge>
                  </div>
                  <h2 className="text-h3">{course.title[locale]}</h2>
                  <p className="text-small" style={{ color: 'var(--text-secondary)' }}>
                    {isAr
                      ? 'لم يقم محاضر هذه الدورة بإنشاء مجتمع لها بعد. سيُفتح لك تلقائياً فور إنشائه.'
                      : 'The instructor has not created a community for this course yet. It will unlock automatically once created.'}
                  </p>
                </Card>
              );
            }

            return (
              <Card key={course.slug} interactive className="feature-card" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div className="feature-card__icon feature-card__icon--teal" aria-hidden="true">
                    <MessageSquare size={20} />
                  </div>
                  <div className="section-header__meta">
                    <Badge variant="neutral">
                      {t('student.community.postsCount', { count: coursePosts.length })}
                    </Badge>
                    {announcementsCount > 0 ? (
                      <Badge variant="brand">{t('student.community.announcementBadge')}</Badge>
                    ) : null}
                  </div>
                </div>

                <div>
                  <h2 className="text-h3">{community.title[locale]}</h2>
                  <div className="text-caption" style={{ color: 'var(--brand-blue-text)', marginBlockStart: 2 }}>
                    {course.title[locale]}
                  </div>
                </div>
                <p className="text-small">
                  {latest
                    ? latest.content[locale]
                    : community.description[locale] || t('student.community.noPosts')}
                </p>

                <div style={{ marginBlockStart: 'auto', paddingBlockStart: 8 }}>
                  <Link
                    to={`/student/community/${course.slug}`}
                    className="ui-btn ui-btn--primary ui-btn--sm"
                  >
                    {t('student.community.openCommunity')}
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
