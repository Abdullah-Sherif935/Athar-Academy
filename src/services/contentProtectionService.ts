import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { isUuid } from './lmsService';

export type ContentProtectionEventType =
  | 'screenshot_key'
  | 'tab_hidden'
  | 'context_menu'
  | 'devtools';

export interface ContentProtectionSummaryRow {
  studentId: string;
  studentNameAr: string;
  studentNameEn: string;
  studentEmail: string;
  courseId: string;
  courseCode: string;
  courseTitleAr: string;
  courseTitleEn: string;
  screenshotKeyCount: number;
  tabHiddenCount: number;
  contextMenuCount: number;
  devtoolsCount: number;
  totalCount: number;
  lastEventAt: string;
}

/**
 * Fire-and-forget content protection event logger.
 * Never throws or surfaces errors to the student.
 */
export function logContentProtectionEvent(params: {
  courseId?: string | null;
  lessonId?: string | null;
  eventType: ContentProtectionEventType;
}): void {
  if (!isSupabaseConfigured || !supabase) return;
  const courseId = params.courseId?.trim();
  if (!courseId || !isUuid(courseId)) return;

  const lessonId =
    params.lessonId && isUuid(params.lessonId.trim()) ? params.lessonId.trim() : null;
  const userAgent =
    typeof navigator !== 'undefined' && navigator.userAgent
      ? navigator.userAgent.slice(0, 300)
      : null;

  try {
    void Promise.resolve(
      supabase.rpc('rpc_log_content_protection_event', {
        p_course_id: courseId,
        p_lesson_id: lessonId,
        p_event_type: params.eventType,
        p_user_agent: userAgent,
      }),
    ).catch(() => {
      // Intentionally swallowed: protection logging must never disrupt playback
    });
  } catch {
    // Intentionally swallowed
  }
}

function mapSummaryRow(raw: Record<string, unknown>): ContentProtectionSummaryRow {
  return {
    studentId: String(raw.student_id ?? ''),
    studentNameAr: String(raw.student_name_ar ?? ''),
    studentNameEn: String(raw.student_name_en ?? ''),
    studentEmail: String(raw.student_email ?? ''),
    courseId: String(raw.course_id ?? ''),
    courseCode: String(raw.course_code ?? ''),
    courseTitleAr: String(raw.course_title_ar ?? ''),
    courseTitleEn: String(raw.course_title_en ?? ''),
    screenshotKeyCount: Number(raw.screenshot_key_count ?? 0),
    tabHiddenCount: Number(raw.tab_hidden_count ?? 0),
    contextMenuCount: Number(raw.context_menu_count ?? 0),
    devtoolsCount: Number(raw.devtools_count ?? 0),
    totalCount: Number(raw.total_count ?? 0),
    lastEventAt: String(raw.last_event_at ?? ''),
  };
}

export async function fetchContentProtectionSummary(
  courseId?: string | null,
): Promise<{ rows: ContentProtectionSummaryRow[]; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { rows: [] };
  }

  const normalizedCourseId =
    courseId && isUuid(courseId.trim()) ? courseId.trim() : null;

  const { data, error } = await supabase.rpc('rpc_get_content_protection_summary', {
    p_course_id: normalizedCourseId,
  });

  if (error) {
    return { rows: [], error: error.message };
  }

  if (!Array.isArray(data)) {
    return { rows: [] };
  }

  return {
    rows: data
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(mapSummaryRow),
  };
}
