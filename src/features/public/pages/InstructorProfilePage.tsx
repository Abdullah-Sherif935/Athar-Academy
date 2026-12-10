import { Award, Briefcase, ExternalLink, FolderSearch, MessageSquare, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { CourseCard, SectionHeading, StarRating } from '../../../components/shared';
import { Badge, Card, EmptyState, Skeleton } from '../../../components/ui';
import { isUuid } from '../../../services/lmsService';
import {
  fetchAllCourseRatingSummaries,
  fetchInstructorRatingSummary,
  type CourseRatingBadgeMap,
  type InstructorRatingSummary,
} from '../../../services/reviewService';
import { sanitizeExternalUrl } from '../../../utils/safeUrl';

const STAR_LEVELS = [5, 4, 3, 2, 1] as const;

function formatReviewDate(isoDate: string, locale: 'ar' | 'en'): string {
  if (!isoDate) return '';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function InstructorProfilePage() {
  const { slug = '' } = useParams();
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const {
    instructors: liveInstructors,
    courses: liveCourses,
    getCourseDbId,
  } = usePlatformDemo();

  const liveInstructor = liveInstructors.find((i) => i.slug === slug);
  const instructor = liveInstructor;
  const instructorUserId = liveInstructor?.userId;
  const hasValidUserId = Boolean(instructorUserId && isUuid(instructorUserId));

  const [ratingSummary, setRatingSummary] = useState<InstructorRatingSummary | null>(null);
  const [ratingLoading, setRatingLoading] = useState<boolean>(false);
  const [courseRatings, setCourseRatings] = useState<CourseRatingBadgeMap>({});

  useEffect(() => {
    if (!hasValidUserId || !instructorUserId) {
      setRatingSummary(null);
      setRatingLoading(false);
      return;
    }

    let cancelled = false;
    setRatingLoading(true);
    void fetchInstructorRatingSummary(instructorUserId).then(({ summary }) => {
      if (cancelled) return;
      setRatingLoading(false);
      if (summary) {
        setRatingSummary(summary);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [hasValidUserId, instructorUserId]);

  useEffect(() => {
    let cancelled = false;
    void fetchAllCourseRatingSummaries().then(({ badges }) => {
      if (!cancelled) {
        setCourseRatings(badges);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!instructor) {
    return (
      <section className="section">
        <div className="container">
          <EmptyState
            icon={<FolderSearch size={24} />}
            title={t('instructorProfile.notFoundTitle')}
            description={t('instructorProfile.notFoundDescription')}
            action={
              <Link to="/instructors" className="ui-btn ui-btn--primary ui-btn--md">
                {t('common.viewAllInstructors')}
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  const courses = liveCourses.filter(
    (c) => c.status === 'published' && !c.suspended && c.instructorSlugs.includes(instructor.slug),
  );

  const safeWebsiteUrl = sanitizeExternalUrl(instructor.socialLinks?.website);
  const safeLinkedinUrl = sanitizeExternalUrl(instructor.socialLinks?.linkedin);

  return (
    <>
      <section className="page-banner">
        <div className="container">
          <div className="page-banner__inner">
            <nav className="breadcrumb" aria-label={t('a11y.breadcrumb')}>
              <Link to="/">{t('nav.home')}</Link>
              <span aria-hidden="true">/</span>
              <Link to="/instructors">{t('nav.instructors')}</Link>
              <span aria-hidden="true">/</span>
              <span>{instructor.name[locale]}</span>
            </nav>

            <div className="instructor-card__header" style={{ marginBlockStart: 6 }}>
              <div
                className={`instructor-avatar instructor-avatar--lg accent-badge--${instructor.accent}`}
                style={instructor.avatarUrl ? { overflow: 'hidden', padding: 0 } : undefined}
                aria-hidden={!instructor.avatarUrl}
              >
                {instructor.avatarUrl ? (
                  <img
                    src={instructor.avatarUrl}
                    alt={instructor.name[locale]}
                    decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                ) : (
                  instructor.initials
                )}
              </div>
              <div>
                <div className="section-header__meta" style={{ marginBlockEnd: 6 }}>
                  <Badge variant="brand">{t('instructorProfile.eyebrow')}</Badge>
                  {ratingSummary && ratingSummary.reviewCount > 0 ? (
                    <span className="course-rating-pill">
                      <Star
                        size={13}
                        style={{ color: '#F59E0B', fill: '#F59E0B' }}
                        aria-hidden="true"
                      />
                      <span className="ltr-inline">{ratingSummary.avgRating.toFixed(1)}</span>
                      <span className="course-rating-pill__count ltr-inline">
                        ({ratingSummary.reviewCount})
                      </span>
                    </span>
                  ) : null}
                </div>
                <h1 className="text-h1">{instructor.name[locale]}</h1>
                <p className="text-body" style={{ marginBlockStart: 4 }}>
                  {instructor.title[locale]}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container details-layout">
          <div className="details-stack">
            <Card>
              <h2 className="text-h2" style={{ marginBlockEnd: 12 }}>
                {t('instructorProfile.bioTitle')}
              </h2>
              <p className="text-body">{instructor.biography[locale]}</p>
            </Card>

            {instructor.experience.length > 0 ? (
              <Card>
                <h2 className="text-h2" style={{ marginBlockEnd: 14 }}>
                  {t('instructorProfile.experienceTitle')}
                </h2>
                <div className="details-stack" style={{ gap: 14 }}>
                  {instructor.experience.map((exp, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 12,
                        paddingBlockEnd: idx < instructor.experience.length - 1 ? 14 : 0,
                        borderBlockEnd:
                          idx < instructor.experience.length - 1 ? '1px solid var(--border)' : 'none',
                      }}
                    >
                      <Briefcase
                        size={18}
                        style={{ color: 'var(--brand-blue)', marginBlockStart: 4, flexShrink: 0 }}
                        aria-hidden="true"
                      />
                      <div>
                        <div
                          className="text-body"
                          style={{ fontWeight: 700, color: 'var(--text-primary)' }}
                        >
                          {exp.role[locale]}
                        </div>
                        <div className="text-small" style={{ color: 'var(--text-secondary)' }}>
                          {exp.organization[locale]} · {exp.period[locale]}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* Instructor Aggregated 5-Star Rating & Recent Student Feedback */}
            {hasValidUserId ? (
              <div className="reviews-section">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <h2 className="text-h2" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Award size={22} style={{ color: 'var(--brand-orange)' }} aria-hidden="true" />
                    <span>
                      {isAr ? 'تقييم الطلاب للمحاضر' : 'Instructor Ratings & Student Feedback'}
                    </span>
                  </h2>
                  {ratingSummary && ratingSummary.reviewCount > 0 ? (
                    <Badge variant="orange">
                      <span className="ltr-inline">
                        ★ {ratingSummary.avgRating.toFixed(1)} ({ratingSummary.reviewCount})
                      </span>
                    </Badge>
                  ) : null}
                </div>

                {ratingLoading && !ratingSummary ? (
                  <Card className="details-stack" style={{ gap: 14 }}>
                    <Skeleton height="24px" width="40%" />
                    <Skeleton height="92px" width="100%" />
                  </Card>
                ) : ratingSummary ? (
                  <>
                    <Card>
                      <div className="reviews-summary-grid">
                        <div className="reviews-summary-score">
                          <div className="reviews-summary-score__number ltr-inline">
                            {ratingSummary.reviewCount > 0
                              ? ratingSummary.avgRating.toFixed(1)
                              : '—'}
                            {ratingSummary.reviewCount > 0 ? (
                              <span className="reviews-summary-score__out-of"> / 5</span>
                            ) : null}
                          </div>
                          <StarRating
                            value={ratingSummary.avgRating}
                            readOnly
                            size="md"
                            locale={locale}
                          />
                          <span className="reviews-summary-score__count">
                            {ratingSummary.reviewCount === 0
                              ? isAr
                                ? 'لا توجد تقييمات بعد'
                                : 'No ratings yet'
                              : isAr
                                ? `بناءً على ${ratingSummary.reviewCount} ${
                                    ratingSummary.reviewCount === 1 ? 'تقييم' : 'تقييمات'
                                  }`
                                : `Based on ${ratingSummary.reviewCount} ${
                                    ratingSummary.reviewCount === 1 ? 'review' : 'reviews'
                                  }`}
                          </span>
                        </div>

                        <div
                          className="reviews-dist-list"
                          aria-label={isAr ? 'توزيع النجوم للمحاضر' : 'Instructor star distribution'}
                        >
                          {STAR_LEVELS.map((star) => {
                            const countForStar = ratingSummary.starDistribution[star] ?? 0;
                            const pct =
                              ratingSummary.reviewCount > 0
                                ? Math.round((countForStar / ratingSummary.reviewCount) * 100)
                                : 0;

                            return (
                              <div key={star} className="reviews-dist-row">
                                <span className="reviews-dist-row__label ltr-inline">
                                  <span>{star}</span>
                                  <Star
                                    size={13}
                                    style={{ color: '#F59E0B', fill: '#F59E0B' }}
                                    aria-hidden="true"
                                  />
                                </span>
                                <div
                                  className="reviews-dist-row__track"
                                  role="progressbar"
                                  aria-valuenow={pct}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                >
                                  <div
                                    className="reviews-dist-row__fill"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="reviews-dist-row__pct ltr-inline">{pct}%</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </Card>

                    {ratingSummary.reviews.length > 0 ? (
                      <div className="reviews-list">
                        {ratingSummary.reviews.map((item) => {
                          const studentName = isAr
                            ? item.studentNameAr || item.studentNameEn || 'طالب مشترك'
                            : item.studentNameEn || item.studentNameAr || 'Verified Student';
                          const courseTitle = isAr
                            ? item.courseTitleAr || item.courseTitleEn
                            : item.courseTitleEn || item.courseTitleAr;
                          const feedbackText = item.instructorComment || item.comment;
                          const formattedDate = formatReviewDate(item.createdAt, locale);

                          return (
                            <Card key={item.id} className="review-item-card">
                              <div className="review-item-card__head">
                                <div className="review-item-card__author">
                                  <div className="review-item-card__avatar" aria-hidden="true">
                                    {item.studentInitials || 'AA'}
                                  </div>
                                  <div className="review-item-card__meta">
                                    <div className="review-item-card__name-row">
                                      <span className="review-item-card__name">{studentName}</span>
                                      <Badge variant="teal">
                                        {isAr ? 'طالب مشترك' : 'Verified Student'}
                                      </Badge>
                                    </div>
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                        gap: 8,
                                      }}
                                    >
                                      {courseTitle && item.courseSlug ? (
                                        <Link
                                          to={`/courses/${item.courseSlug}`}
                                          className="text-caption"
                                          style={{
                                            color: 'var(--brand-blue-text)',
                                            fontWeight: 600,
                                            textDecoration: 'none',
                                          }}
                                        >
                                          {courseTitle}
                                        </Link>
                                      ) : null}
                                      {formattedDate ? (
                                        <span className="review-item-card__date">
                                          {courseTitle ? '· ' : ''}
                                          {formattedDate}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>

                                <StarRating
                                  value={item.instructorRating}
                                  readOnly
                                  size="sm"
                                  showValue
                                  locale={locale}
                                />
                              </div>

                              {feedbackText ? (
                                <p className="review-item-card__comment">{feedbackText}</p>
                              ) : null}
                            </Card>
                          );
                        })}
                      </div>
                    ) : (
                      <EmptyState
                        icon={<MessageSquare size={22} />}
                        title={isAr ? 'لا توجد تقييمات للمحاضر بعد' : 'No Instructor Reviews Yet'}
                        description={
                          isAr
                            ? 'ستظهر هنا آراء الطلاب المشتركين في دورات هذا المحاضر فور نشرها.'
                            : 'Verified student feedback from this instructor’s courses will appear here once submitted.'
                        }
                      />
                    )}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <aside className="details-sidebar">
            {instructor.expertise.length > 0 ? (
              <Card>
                <h2 className="text-h3" style={{ marginBlockEnd: 12 }}>
                  {t('instructorProfile.expertiseTitle')}
                </h2>
                <div className="instructor-card__tags">
                  {instructor.expertise.map((item, idx) => (
                    <Badge key={idx} variant="teal">
                      {item[locale]}
                    </Badge>
                  ))}
                </div>
              </Card>
            ) : null}

            {safeWebsiteUrl || safeLinkedinUrl ? (
              <Card>
                <h2 className="text-h3" style={{ marginBlockEnd: 10 }}>
                  {t('instructorProfile.socialTitle')}
                </h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {safeWebsiteUrl ? (
                    <a
                      href={safeWebsiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="card-inline-link"
                    >
                      <span>{t('instructorProfile.websiteLabel')}</span>
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  ) : null}
                  {safeLinkedinUrl ? (
                    <a
                      href={safeLinkedinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="card-inline-link"
                    >
                      <span>LinkedIn</span>
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </Card>
            ) : null}
          </aside>
        </div>
      </section>

      {courses.length > 0 ? (
        <section className="section surface-band">
          <div className="container">
            <SectionHeading
              eyebrow={t('nav.courses')}
              title={t('instructorProfile.coursesTitle')}
            />
            <div className="grid-2">
              {courses.map((course) => {
                const dbId = getCourseDbId(course.slug);
                const badge = dbId ? courseRatings[dbId] : undefined;
                return (
                  <CourseCard
                    key={course.slug}
                    course={course}
                    ratingSummary={
                      badge && badge.courseReviewCount > 0
                        ? {
                            avgRating: badge.courseAvgRating,
                            reviewCount: badge.courseReviewCount,
                          }
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
