import {
  Award,
  CheckCircle2,
  Edit3,
  MessageSquare,
  Send,
  Star,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { isUuid } from '../../services/lmsService';
import {
  fetchCourseReviews,
  upsertCourseReview,
  type CourseReviewItem,
  type CourseReviewsPayload,
} from '../../services/reviewService';
import { Alert, Badge, Button, Card, EmptyState, Skeleton, Textarea } from '../ui';
import { StarRating } from './StarRating';
import './reviews.css';

export interface CourseReviewsSectionProps {
  courseId?: string;
  instructorName?: string;
  locale: 'ar' | 'en';
}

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

function getStudentDisplayName(review: CourseReviewItem, locale: 'ar' | 'en'): string {
  if (locale === 'ar') {
    return review.studentNameAr || review.studentNameEn || 'طالب مشترك';
  }
  return review.studentNameEn || review.studentNameAr || 'Verified Student';
}

export function CourseReviewsSection({
  courseId,
  instructorName,
  locale,
}: CourseReviewsSectionProps) {
  const isAr = locale === 'ar';
  const validCourseId = Boolean(courseId && isUuid(courseId));

  const [payload, setPayload] = useState<CourseReviewsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [courseRating, setCourseRating] = useState<number>(5);
  const [instructorRating, setInstructorRating] = useState<number>(5);
  const [courseComment, setCourseComment] = useState<string>('');
  const [instructorComment, setInstructorComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const syncFormFromReview = useCallback((review: CourseReviewItem | null) => {
    if (review) {
      setCourseRating(review.rating > 0 ? review.rating : 5);
      setInstructorRating(
        review.instructorRating != null && review.instructorRating > 0
          ? review.instructorRating
          : 5,
      );
      setCourseComment(review.comment ?? '');
      setInstructorComment(review.instructorComment ?? '');
    } else {
      setCourseRating(5);
      setInstructorRating(5);
      setCourseComment('');
      setInstructorComment('');
    }
  }, []);

  const loadReviews = useCallback(async () => {
    if (!courseId || !isUuid(courseId)) return;
    setLoading(true);
    setLoadError(null);
    const { data, error } = await fetchCourseReviews(courseId);
    setLoading(false);

    if (error || !data) {
      setLoadError(
        error ??
          (isAr ? 'تعذر تحميل التقييمات حاليًا.' : 'Unable to load reviews right now.'),
      );
      return;
    }

    setPayload(data);
    syncFormFromReview(data.myReview);
  }, [courseId, isAr, syncFormFromReview]);

  useEffect(() => {
    if (!validCourseId || !courseId) {
      setPayload(null);
      setLoadError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void fetchCourseReviews(courseId).then(({ data, error }) => {
      if (cancelled) return;
      setLoading(false);
      if (error || !data) {
        setLoadError(
          error ??
            (isAr ? 'تعذر تحميل التقييمات حاليًا.' : 'Unable to load reviews right now.'),
        );
        return;
      }
      setPayload(data);
      syncFormFromReview(data.myReview);
      setIsEditing(false);
    });

    return () => {
      cancelled = true;
    };
  }, [courseId, isAr, syncFormFromReview, validCourseId]);

  if (!validCourseId) {
    return null;
  }

  const handleOpenEdit = () => {
    syncFormFromReview(payload?.myReview ?? null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setIsEditing(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!courseId || !isUuid(courseId)) return;

    if (courseRating < 1 || courseRating > 5) {
      setSubmitError(
        isAr
          ? 'يرجى اختيار تقييم للدورة من 1 إلى 5 نجوم.'
          : 'Please select a course rating from 1 to 5 stars.',
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    const { result, error } = await upsertCourseReview({
      courseId,
      rating: courseRating,
      comment: courseComment.slice(0, 1500),
      instructorRating: instructorRating >= 1 && instructorRating <= 5 ? instructorRating : null,
      instructorComment: instructorComment.slice(0, 1000),
    });

    setSubmitting(false);

    if (error || !result) {
      setSubmitError(
        error ??
          (isAr
            ? 'تعذر حفظ تقييمك. يرجى المحاولة مرة أخرى.'
            : 'Failed to save your review. Please try again.'),
      );
      return;
    }

    setIsEditing(false);
    setSubmitSuccess(
      payload?.myReview
        ? isAr
          ? 'تم تحديث تقييمك بنجاح.'
          : 'Your review has been updated.'
        : isAr
          ? 'شكرًا لك! تم نشر تقييمك بنجاح.'
          : 'Thank you! Your review has been published.',
    );

    await loadReviews();
  };

  const summary = payload?.summary;
  const reviews = payload?.reviews ?? [];
  const myReview = payload?.myReview ?? null;
  const canReview = Boolean(payload?.canReview);
  const totalReviews = summary?.courseReviewCount ?? 0;

  return (
    <section
      className="reviews-section"
      aria-label={isAr ? 'تقييمات وآراء الطلاب' : 'Student Ratings & Reviews'}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <h2 className="text-h2">
          {isAr ? 'تقييمات وآراء الطلاب' : 'Student Ratings & Reviews'}
        </h2>
        {totalReviews > 0 ? (
          <Badge variant="orange">
            <span className="ltr-inline">
              ★ {(summary?.courseAvgRating ?? 0).toFixed(1)} ({totalReviews})
            </span>
          </Badge>
        ) : null}
      </div>

      {loading && !payload ? (
        <Card className="details-stack" style={{ gap: 14 }}>
          <Skeleton height="24px" width="35%" />
          <Skeleton height="96px" width="100%" />
          <Skeleton height="64px" width="100%" />
        </Card>
      ) : loadError && !payload ? (
        <Alert variant="warning" title={isAr ? 'تعذر تحميل التقييمات' : 'Unable to Load Reviews'}>
          {loadError}
        </Alert>
      ) : (
        <>
          {/* Summary Dashboard Card */}
          <Card>
            <div className="reviews-summary-grid">
              <div className="reviews-summary-score">
                <div className="reviews-summary-score__number ltr-inline">
                  {totalReviews > 0 ? (summary?.courseAvgRating ?? 0).toFixed(1) : '—'}
                  {totalReviews > 0 ? (
                    <span className="reviews-summary-score__out-of"> / 5</span>
                  ) : null}
                </div>
                <StarRating
                  value={summary?.courseAvgRating ?? 0}
                  readOnly
                  size="md"
                  locale={locale}
                />
                <span className="reviews-summary-score__count">
                  {totalReviews === 0
                    ? isAr
                      ? 'لا توجد تقييمات بعد'
                      : 'No ratings yet'
                    : isAr
                      ? `بناءً على ${totalReviews} ${totalReviews === 1 ? 'تقييم' : 'تقييمات'}`
                      : `Based on ${totalReviews} ${totalReviews === 1 ? 'review' : 'reviews'}`}
                </span>
              </div>

              <div className="reviews-dist-list" aria-label={isAr ? 'توزيع النجوم' : 'Star distribution'}>
                {STAR_LEVELS.map((star) => {
                  const countForStar = summary?.starDistribution[star] ?? 0;
                  const pct =
                    totalReviews > 0 ? Math.round((countForStar / totalReviews) * 100) : 0;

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
                      <div className="reviews-dist-row__track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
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

            {summary && summary.instructorReviewCount > 0 ? (
              <div className="reviews-instructor-badge">
                <div className="reviews-instructor-badge__info">
                  <Award
                    size={18}
                    style={{ color: 'var(--brand-teal-text)', flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <span className="reviews-instructor-badge__label">
                    {isAr ? 'تقييم المحاضر' : 'Instructor Rating'}
                  </span>
                  {instructorName ? (
                    <span className="reviews-instructor-badge__name">· {instructorName}</span>
                  ) : null}
                </div>
                <div className="reviews-instructor-badge__score">
                  <Star
                    size={16}
                    style={{ color: '#F59E0B', fill: '#F59E0B' }}
                    aria-hidden="true"
                  />
                  <span className="ltr-inline">
                    {summary.instructorAvgRating.toFixed(1)} / 5
                  </span>
                  <span className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                    ({summary.instructorReviewCount})
                  </span>
                </div>
              </div>
            ) : null}
          </Card>

          {submitSuccess ? (
            <Alert variant="success" title={submitSuccess} />
          ) : null}

          {/* Interactive Review Form — ONLY for active enrolled students */}
          {canReview ? (
            myReview && !isEditing ? (
              <Card className="reviews-my-card">
                <div className="reviews-my-card__head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <CheckCircle2
                      size={18}
                      style={{ color: 'var(--brand-teal-text)' }}
                      aria-hidden="true"
                    />
                    <h3 className="text-h3">
                      {isAr ? 'تقييمك الحالي' : 'Your Current Review'}
                    </h3>
                    {myReview.status === 'pending' ? (
                      <Badge variant="warning">
                        {isAr ? 'قيد المراجعة' : 'Pending Review'}
                      </Badge>
                    ) : myReview.status === 'hidden' ? (
                      <Badge variant="neutral">
                        {isAr ? 'مخفي' : 'Hidden'}
                      </Badge>
                    ) : (
                      <Badge variant="teal">
                        {isAr ? 'منشور' : 'Published'}
                      </Badge>
                    )}
                  </div>
                  <Button variant="secondary" size="sm" onClick={handleOpenEdit}>
                    <Edit3 size={14} aria-hidden="true" />{' '}
                    {isAr ? 'تعديل التقييم' : 'Edit Review'}
                  </Button>
                </div>

                <div className="review-item-card__ratings">
                  <StarRating
                    value={myReview.rating}
                    readOnly
                    size="sm"
                    showValue
                    locale={locale}
                  />
                  {myReview.instructorRating != null && myReview.instructorRating > 0 ? (
                    <span className="review-item-card__instructor-pill">
                      <Star
                        size={13}
                        style={{ color: '#F59E0B', fill: '#F59E0B' }}
                        aria-hidden="true"
                      />
                      <span>
                        {isAr
                          ? `تقييم المحاضر: ${myReview.instructorRating}/5`
                          : `Instructor: ${myReview.instructorRating}/5`}
                      </span>
                    </span>
                  ) : null}
                </div>

                {myReview.comment ? (
                  <p className="review-item-card__comment">{myReview.comment}</p>
                ) : null}

                {myReview.instructorComment ? (
                  <div className="review-item-card__instructor-callout">
                    <span className="review-item-card__instructor-callout-title">
                      <UserCheck size={14} aria-hidden="true" />
                      {isAr ? 'ملاحظتك حول أسلوب المحاضر' : 'Your Feedback on Instructor'}
                    </span>
                    <p className="review-item-card__instructor-callout-body">
                      {myReview.instructorComment}
                    </p>
                  </div>
                ) : null}
              </Card>
            ) : (
              <Card className="reviews-form-card">
                <form onSubmit={handleSubmit} className="details-stack" style={{ gap: 16 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div>
                      <h3 className="text-h3">
                        {myReview
                          ? isAr
                            ? 'تعديل تقييمك للدورة والمحاضر'
                            : 'Edit Your Course & Instructor Review'
                          : isAr
                            ? 'شارك تقييمك للدورة والمحاضر'
                            : 'Rate & Review This Course & Instructor'}
                      </h3>
                      <p className="text-small" style={{ color: 'var(--text-secondary)', marginBlockStart: 4 }}>
                        {isAr
                          ? 'تقييمك الصادق يساعد الطلاب الآخرين على اختيار الدورة المناسبة.'
                          : 'Your honest feedback helps prospective learners choose the right course.'}
                      </p>
                    </div>
                  </div>

                  {submitError ? <Alert variant="error" title={submitError} /> : null}

                  <div className="reviews-form-grid">
                    <div className="reviews-rating-picker">
                      <span className="reviews-rating-picker__label">
                        {isAr ? 'تقييم الدورة (من 5 نجوم) *' : 'Course Rating (out of 5 stars) *'}
                      </span>
                      <StarRating
                        value={courseRating}
                        readOnly={false}
                        onChange={setCourseRating}
                        size="lg"
                        showValue
                        locale={locale}
                        disabled={submitting}
                        ariaLabel={isAr ? 'تقييم الدورة من 5 نجوم' : 'Course rating out of 5 stars'}
                      />
                    </div>

                    <div className="reviews-rating-picker">
                      <span className="reviews-rating-picker__label">
                        {instructorName
                          ? isAr
                            ? `تقييم المحاضر — ${instructorName} (من 5 نجوم)`
                            : `Instructor Rating — ${instructorName} (out of 5 stars)`
                          : isAr
                            ? 'تقييم المحاضر (من 5 نجوم)'
                            : 'Instructor Rating (out of 5 stars)'}
                      </span>
                      <StarRating
                        value={instructorRating}
                        readOnly={false}
                        onChange={setInstructorRating}
                        size="lg"
                        showValue
                        locale={locale}
                        disabled={submitting}
                        ariaLabel={
                          isAr ? 'تقييم المحاضر من 5 نجوم' : 'Instructor rating out of 5 stars'
                        }
                      />
                    </div>
                  </div>

                  <div>
                    <Textarea
                      label={isAr ? 'تعليقك حول الدورة' : 'Your Review of the Course'}
                      placeholder={
                        isAr
                          ? 'ما أكثر ما أعجبك في محتوى الدورة وتطبيقاتها؟'
                          : 'What did you find most valuable about the course content and structure?'
                      }
                      rows={3}
                      maxLength={1500}
                      value={courseComment}
                      onChange={(e) => setCourseComment(e.target.value)}
                      disabled={submitting}
                    />
                    <div className="reviews-char-count ltr-inline">
                      {courseComment.length} / 1500
                    </div>
                  </div>

                  <div>
                    <Textarea
                      label={
                        isAr
                          ? 'ملاحظتك حول أسلوب المحاضر (اختياري)'
                          : 'Feedback on Instructor Style (Optional)'
                      }
                      placeholder={
                        isAr
                          ? 'شارك رأيك في وضوح الشرح والتفاعل والمتابعة...'
                          : 'Share your thoughts on explanation clarity, pacing, and support...'
                      }
                      rows={2}
                      maxLength={1000}
                      value={instructorComment}
                      onChange={(e) => setInstructorComment(e.target.value)}
                      disabled={submitting}
                    />
                    <div className="reviews-char-count ltr-inline">
                      {instructorComment.length} / 1000
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <Button type="submit" variant="primary" isLoading={submitting}>
                      <Send size={15} aria-hidden="true" />{' '}
                      {myReview
                        ? isAr
                          ? 'حفظ التعديلات'
                          : 'Save Changes'
                        : isAr
                          ? 'نشر التقييم'
                          : 'Submit Review'}
                    </Button>
                    {myReview ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={submitting}
                        onClick={() => {
                          setIsEditing(false);
                          setSubmitError(null);
                        }}
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </Button>
                    ) : null}
                  </div>
                </form>
              </Card>
            )
          ) : null}

          {/* Approved Student Reviews List — Visible to ALL visitors */}
          {reviews.length > 0 ? (
            <div className="reviews-list">
              {reviews.map((review) => {
                const studentName = getStudentDisplayName(review, locale);
                const formattedDate = formatReviewDate(review.createdAt, locale);

                return (
                  <Card key={review.id} className="review-item-card">
                    <div className="review-item-card__head">
                      <div className="review-item-card__author">
                        <div className="review-item-card__avatar" aria-hidden="true">
                          {review.studentInitials || 'AA'}
                        </div>
                        <div className="review-item-card__meta">
                          <div className="review-item-card__name-row">
                            <span className="review-item-card__name">{studentName}</span>
                            <Badge variant="teal">
                              {isAr ? 'طالب مشترك' : 'Verified Student'}
                            </Badge>
                          </div>
                          {formattedDate ? (
                            <span className="review-item-card__date">{formattedDate}</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="review-item-card__ratings">
                        <StarRating
                          value={review.rating}
                          readOnly
                          size="sm"
                          showValue
                          locale={locale}
                        />
                        {review.instructorRating != null && review.instructorRating > 0 ? (
                          <span className="review-item-card__instructor-pill">
                            <Star
                              size={12}
                              style={{ color: '#F59E0B', fill: '#F59E0B' }}
                              aria-hidden="true"
                            />
                            <span>
                              {isAr
                                ? `تقييم المحاضر: ${review.instructorRating}/5`
                                : `Instructor: ${review.instructorRating}/5`}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {review.comment ? (
                      <p className="review-item-card__comment">{review.comment}</p>
                    ) : null}

                    {review.instructorComment ? (
                      <div className="review-item-card__instructor-callout">
                        <span className="review-item-card__instructor-callout-title">
                          <UserCheck size={14} aria-hidden="true" />
                          {isAr ? 'رأي الطالب في أسلوب المحاضر' : 'Feedback on Instructor'}
                        </span>
                        <p className="review-item-card__instructor-callout-body">
                          {review.instructorComment}
                        </p>
                      </div>
                    ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<MessageSquare size={22} />}
              title={isAr ? 'لا توجد تقييمات بعد' : 'No Reviews Yet'}
              description={
                canReview
                  ? isAr
                    ? 'كن أول طالب يشارك تجربته وتقييمه لهذه الدورة!'
                    : 'Be the first enrolled student to share your experience with this course!'
                  : isAr
                    ? 'ستظهر هنا تقييمات وآراء الطلاب المشتركين فور نشرها.'
                    : 'Verified student reviews and ratings will appear here once submitted.'
              }
            />
          )}
        </>
      )}
    </section>
  );
}
