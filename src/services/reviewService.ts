import { supabase } from '../lib/supabase';
import { isUuid } from './lmsService';

export interface StarDistribution {
  5: number;
  4: number;
  3: number;
  2: number;
  1: number;
}

export interface CourseReviewItem {
  id: string;
  courseId: string;
  studentId: string;
  studentNameAr: string;
  studentNameEn: string;
  studentInitials: string;
  rating: number;
  comment: string;
  instructorId: string | null;
  instructorRating: number | null;
  instructorComment: string;
  status?: 'pending' | 'approved' | 'hidden';
  createdAt: string;
  updatedAt: string;
  isOwn: boolean;
}

export interface CourseReviewSummary {
  courseAvgRating: number;
  courseReviewCount: number;
  instructorAvgRating: number;
  instructorReviewCount: number;
  starDistribution: StarDistribution;
}

export interface CourseReviewsPayload {
  summary: CourseReviewSummary;
  reviews: CourseReviewItem[];
  myReview: CourseReviewItem | null;
  canReview: boolean;
}

export interface InstructorReviewItem {
  id: string;
  courseId: string;
  courseTitleAr: string;
  courseTitleEn: string;
  courseSlug: string;
  studentNameAr: string;
  studentNameEn: string;
  studentInitials: string;
  instructorRating: number;
  instructorComment: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface InstructorRatingSummary {
  avgRating: number;
  reviewCount: number;
  starDistribution: StarDistribution;
  reviews: InstructorReviewItem[];
}

export interface CourseRatingBadge {
  courseAvgRating: number;
  courseReviewCount: number;
  instructorAvgRating: number;
  instructorReviewCount: number;
}

export type CourseRatingBadgeMap = Record<string, CourseRatingBadge>;

export interface UpsertCourseReviewInput {
  courseId: string;
  rating: number;
  comment?: string;
  instructorRating?: number | null;
  instructorComment?: string;
}

export interface UpsertCourseReviewResult {
  reviewId: string;
  status: 'pending' | 'approved' | 'hidden';
  rating: number;
  instructorRating: number | null;
}

const EMPTY_STAR_DISTRIBUTION: StarDistribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

function parseStarDistribution(raw: unknown): StarDistribution {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STAR_DISTRIBUTION };
  const obj = raw as Record<string, unknown>;
  return {
    5: Number(obj['5'] ?? 0),
    4: Number(obj['4'] ?? 0),
    3: Number(obj['3'] ?? 0),
    2: Number(obj['2'] ?? 0),
    1: Number(obj['1'] ?? 0),
  };
}

function parseReviewStatus(val: unknown): 'pending' | 'approved' | 'hidden' | undefined {
  if (val === 'pending' || val === 'approved' || val === 'hidden') return val;
  return undefined;
}

function mapCourseReviewItem(raw: Record<string, unknown>): CourseReviewItem {
  return {
    id: String(raw.id ?? ''),
    courseId: String(raw.course_id ?? ''),
    studentId: String(raw.student_id ?? ''),
    studentNameAr: String(raw.student_name_ar ?? ''),
    studentNameEn: String(raw.student_name_en ?? ''),
    studentInitials: String(raw.student_initials ?? 'AA'),
    rating: Number(raw.rating ?? 0),
    comment: String(raw.comment ?? ''),
    instructorId: typeof raw.instructor_id === 'string' ? raw.instructor_id : null,
    instructorRating: raw.instructor_rating != null ? Number(raw.instructor_rating) : null,
    instructorComment: String(raw.instructor_comment ?? ''),
    status: parseReviewStatus(raw.status),
    createdAt: String(raw.created_at ?? ''),
    updatedAt: String(raw.updated_at ?? ''),
    isOwn: Boolean(raw.is_own),
  };
}

function mapInstructorReviewItem(raw: Record<string, unknown>): InstructorReviewItem {
  return {
    id: String(raw.id ?? ''),
    courseId: String(raw.course_id ?? ''),
    courseTitleAr: String(raw.course_title_ar ?? ''),
    courseTitleEn: String(raw.course_title_en ?? ''),
    courseSlug: String(raw.course_slug ?? ''),
    studentNameAr: String(raw.student_name_ar ?? ''),
    studentNameEn: String(raw.student_name_en ?? ''),
    studentInitials: String(raw.student_initials ?? 'AA'),
    instructorRating: Number(raw.instructor_rating ?? 0),
    instructorComment: String(raw.instructor_comment ?? ''),
    rating: Number(raw.rating ?? 0),
    comment: String(raw.comment ?? ''),
    createdAt: String(raw.created_at ?? ''),
  };
}

export async function fetchCourseReviews(courseId: string): Promise<{
  data: CourseReviewsPayload | null;
  error: string | null;
}> {
  if (!supabase) return { data: null, error: 'Supabase client is not configured.' };
  if (!isUuid(courseId)) return { data: null, error: 'Invalid course ID.' };

  const { data, error } = await supabase.rpc('rpc_get_course_reviews', {
    p_course_id: courseId,
  });

  if (error) return { data: null, error: error.message };
  if (!data || typeof data !== 'object') {
    return { data: null, error: 'Unexpected course reviews response.' };
  }

  const row = data as Record<string, unknown>;
  const rawSummary = (row.summary && typeof row.summary === 'object'
    ? row.summary
    : {}) as Record<string, unknown>;
  const rawReviews = Array.isArray(row.reviews)
    ? (row.reviews as Array<Record<string, unknown>>)
    : [];
  const rawMyReview =
    row.my_review && typeof row.my_review === 'object'
      ? (row.my_review as Record<string, unknown>)
      : null;

  return {
    data: {
      summary: {
        courseAvgRating: Number(rawSummary.course_avg_rating ?? 0),
        courseReviewCount: Number(rawSummary.course_review_count ?? 0),
        instructorAvgRating: Number(rawSummary.instructor_avg_rating ?? 0),
        instructorReviewCount: Number(rawSummary.instructor_review_count ?? 0),
        starDistribution: parseStarDistribution(rawSummary.star_distribution),
      },
      reviews: rawReviews.map(mapCourseReviewItem),
      myReview: rawMyReview ? mapCourseReviewItem(rawMyReview) : null,
      canReview: Boolean(row.can_review),
    },
    error: null,
  };
}

export async function upsertCourseReview(input: UpsertCourseReviewInput): Promise<{
  result: UpsertCourseReviewResult | null;
  error: string | null;
}> {
  if (!supabase) return { result: null, error: 'Supabase client is not configured.' };
  if (!isUuid(input.courseId)) return { result: null, error: 'Invalid course ID.' };

  const { data, error } = await supabase.rpc('rpc_upsert_course_review', {
    p_course_id: input.courseId,
    p_rating: input.rating,
    p_comment: (input.comment ?? '').trim(),
    p_instructor_rating: input.instructorRating ?? null,
    p_instructor_comment: (input.instructorComment ?? '').trim(),
  });

  if (error) return { result: null, error: error.message };
  if (!data || typeof data !== 'object') {
    return { result: null, error: 'Unexpected response while saving review.' };
  }

  const row = data as Record<string, unknown>;
  return {
    result: {
      reviewId: String(row.review_id ?? ''),
      status: parseReviewStatus(row.status) ?? 'approved',
      rating: Number(row.rating ?? input.rating),
      instructorRating: row.instructor_rating != null ? Number(row.instructor_rating) : null,
    },
    error: null,
  };
}

export async function fetchInstructorRatingSummary(instructorId: string): Promise<{
  summary: InstructorRatingSummary | null;
  error: string | null;
}> {
  if (!supabase) return { summary: null, error: 'Supabase client is not configured.' };
  if (!isUuid(instructorId)) return { summary: null, error: 'Invalid instructor ID.' };

  const { data, error } = await supabase.rpc('rpc_get_instructor_rating_summary', {
    p_instructor_id: instructorId,
  });

  if (error) return { summary: null, error: error.message };
  if (!data || typeof data !== 'object') {
    return { summary: null, error: 'Unexpected instructor rating summary response.' };
  }

  const row = data as Record<string, unknown>;
  const rawReviews = Array.isArray(row.reviews)
    ? (row.reviews as Array<Record<string, unknown>>)
    : [];

  return {
    summary: {
      avgRating: Number(row.avg_rating ?? 0),
      reviewCount: Number(row.review_count ?? 0),
      starDistribution: parseStarDistribution(row.star_distribution),
      reviews: rawReviews.map(mapInstructorReviewItem),
    },
    error: null,
  };
}

export async function fetchAllCourseRatingSummaries(): Promise<{
  badges: CourseRatingBadgeMap;
  error: string | null;
}> {
  if (!supabase) return { badges: {}, error: 'Supabase client is not configured.' };

  const { data, error } = await supabase.rpc('rpc_get_all_course_rating_summaries');
  if (error) return { badges: {}, error: error.message };
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { badges: {}, error: null };
  }

  const map: CourseRatingBadgeMap = {};
  for (const [courseId, raw] of Object.entries(data as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    map[courseId] = {
      courseAvgRating: Number(item.course_avg_rating ?? 0),
      courseReviewCount: Number(item.course_review_count ?? 0),
      instructorAvgRating: Number(item.instructor_avg_rating ?? 0),
      instructorReviewCount: Number(item.instructor_review_count ?? 0),
    };
  }

  return { badges: map, error: null };
}
