import { supabase } from '../lib/supabase';
import { isUuid } from './lmsService';

export type ContentModerationStatus =
  | 'published_awaiting_review'
  | 'reviewed_no_action'
  | 'hidden_by_admin'
  | 'correction_requested'
  | 'correction_submitted'
  | 'restored_by_admin';

export type AdminModerationAction =
  | 'mark_reviewed'
  | 'hide_lesson'
  | 'hide_video'
  | 'hide_resource'
  | 'request_correction'
  | 'restore_content';

export interface ContentModerationEventRecord {
  id: string;
  courseId: string;
  courseCode: string;
  courseSlug: string;
  courseTitleAr: string;
  courseTitleEn: string;
  moduleId: string | null;
  lessonId: string | null;
  lessonTitleAr: string | null;
  lessonTitleEn: string | null;
  lessonCurrentVideoUrl: string | null;
  lessonCurrentVideoSourceId: string | null;
  lessonIsHidden: boolean;
  lessonIsVideoHidden: boolean;
  lessonModerationStatus: string;
  resourceId: string | null;
  actorId: string;
  actorRole: 'instructor' | 'super_admin';
  actorNameAr: string;
  actorNameEn: string;
  actorEmail: string;
  actionType: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  moderationStatus: ContentModerationStatus;
  moderationReason: string | null;
  notificationId: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface PublishLessonChangeInput {
  lessonId: string;
  titleAr: string;
  titleEn: string;
  shortDescAr?: string;
  shortDescEn?: string;
  descAr?: string;
  descEn?: string;
  lessonType?: string;
  videoProvider?: string;
  videoUrl?: string | null;
  videoSourceId?: string;
  durationMinutes?: number;
  durationSeconds?: number;
  materialsNoteAr?: string;
  materialsNoteEn?: string;
  isPreview?: boolean;
  publishImmediately?: boolean;
}

export interface PublishLessonChangeResult {
  ok: boolean;
  lessonId?: string;
  status?: string;
  actionType?: string;
  moderationStatus?: string;
  eventId?: string | null;
  notificationId?: string | null;
  isStillHidden?: boolean;
  error?: string;
}

export async function instructorPublishLessonChange(
  input: PublishLessonChangeInput,
): Promise<PublishLessonChangeResult> {
  if (!supabase || !isUuid(input.lessonId)) {
    return { ok: false, error: 'Invalid lesson ID or Supabase not configured.' };
  }

  const { data, error } = await supabase.rpc('rpc_instructor_publish_lesson_change', {
    p_lesson_id: input.lessonId,
    p_title_ar: input.titleAr,
    p_title_en: input.titleEn,
    p_short_desc_ar: input.shortDescAr ?? '',
    p_short_desc_en: input.shortDescEn ?? '',
    p_desc_ar: input.descAr ?? '',
    p_desc_en: input.descEn ?? '',
    p_lesson_type: input.lessonType ?? 'video',
    p_video_provider: input.videoProvider ?? 'youtube_unlisted',
    p_video_url: input.videoUrl ?? null,
    p_video_source_id: input.videoSourceId ?? '',
    p_duration_minutes: input.durationMinutes ?? 15,
    p_materials_note_ar: input.materialsNoteAr ?? '',
    p_materials_note_en: input.materialsNoteEn ?? '',
    p_is_preview: Boolean(input.isPreview),
    p_publish_immediately: input.publishImmediately ?? true,
    p_duration_seconds: input.durationSeconds ?? null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    lessonId: String(payload.lesson_id ?? input.lessonId),
    status: String(payload.status ?? 'published'),
    actionType: String(payload.action_type ?? 'lesson_updated'),
    moderationStatus: String(payload.moderation_status ?? 'published_awaiting_review'),
    eventId: payload.event_id ? String(payload.event_id) : null,
    notificationId: payload.notification_id ? String(payload.notification_id) : null,
    isStillHidden: Boolean(payload.is_still_hidden),
  };
}

export async function instructorLogContentChange(input: {
  courseId: string;
  actionType: string;
  moduleId?: string | null;
  lessonId?: string | null;
  resourceId?: string | null;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
}): Promise<{ ok: boolean; eventId?: string | null; notificationId?: string | null; error?: string }> {
  if (!supabase || !isUuid(input.courseId)) {
    return { ok: false, error: 'Invalid course ID.' };
  }

  const { data, error } = await supabase.rpc('rpc_instructor_log_content_change', {
    p_course_id: input.courseId,
    p_action_type: input.actionType,
    p_module_id: input.moduleId && isUuid(input.moduleId) ? input.moduleId : null,
    p_lesson_id: input.lessonId && isUuid(input.lessonId) ? input.lessonId : null,
    p_resource_id: input.resourceId && isUuid(input.resourceId) ? input.resourceId : null,
    p_previous_value: input.previousValue ?? null,
    p_new_value: input.newValue ?? null,
  });

  if (error) return { ok: false, error: error.message };
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    eventId: payload.event_id ? String(payload.event_id) : null,
    notificationId: payload.notification_id ? String(payload.notification_id) : null,
  };
}

export async function adminModerateContent(input: {
  action: AdminModerationAction;
  courseId: string;
  lessonId?: string | null;
  resourceId?: string | null;
  eventId?: string | null;
  reason: string;
}): Promise<{ ok: boolean; error?: string; moderationStatus?: string }> {
  if (!supabase || !isUuid(input.courseId)) {
    return { ok: false, error: 'Invalid course ID.' };
  }

  const { data, error } = await supabase.rpc('rpc_admin_moderate_content', {
    p_action: input.action,
    p_course_id: input.courseId,
    p_lesson_id: input.lessonId && isUuid(input.lessonId) ? input.lessonId : null,
    p_resource_id: input.resourceId && isUuid(input.resourceId) ? input.resourceId : null,
    p_event_id: input.eventId && isUuid(input.eventId) ? input.eventId : null,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    moderationStatus: payload.moderation_status ? String(payload.moderation_status) : undefined,
  };
}

export async function fetchContentModerationEvents(): Promise<{
  events: ContentModerationEventRecord[];
  error: string | null;
}> {
  if (!supabase) return { events: [], error: 'Supabase not configured.' };

  const { data, error } = await supabase
    .from('content_moderation_events')
    .select(
      `
      id, course_id, module_id, lesson_id, resource_id, actor_id, actor_role,
      action_type, previous_value, new_value, moderation_status, moderation_reason,
      notification_id, reviewed_by, reviewed_at, created_at,
      courses:course_id (code, slug, title_ar, title_en),
      lessons:lesson_id (title_ar, title_en, video_url, video_source_id, is_hidden_by_admin, is_video_hidden_by_admin, admin_moderation_status),
      actor:actor_id (full_name_ar, full_name_en, email)
    `,
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return { events: [], error: error.message };

  const events: ContentModerationEventRecord[] = (data ?? []).map((row) => {
    const course = (Array.isArray(row.courses) ? row.courses[0] : row.courses) as {
      code?: string;
      slug?: string;
      title_ar?: string;
      title_en?: string;
    } | null;
    const lesson = (Array.isArray(row.lessons) ? row.lessons[0] : row.lessons) as {
      title_ar?: string;
      title_en?: string;
      video_url?: string | null;
      video_source_id?: string | null;
      is_hidden_by_admin?: boolean;
      is_video_hidden_by_admin?: boolean;
      admin_moderation_status?: string;
    } | null;
    const actor = (Array.isArray(row.actor) ? row.actor[0] : row.actor) as {
      full_name_ar?: string;
      full_name_en?: string;
      email?: string;
    } | null;

    return {
      id: row.id,
      courseId: row.course_id,
      courseCode: course?.code ?? 'COURSE',
      courseSlug: course?.slug ?? '',
      courseTitleAr: course?.title_ar ?? '',
      courseTitleEn: course?.title_en ?? '',
      moduleId: row.module_id ?? null,
      lessonId: row.lesson_id ?? null,
      lessonTitleAr: lesson?.title_ar ?? null,
      lessonTitleEn: lesson?.title_en ?? null,
      lessonCurrentVideoUrl: lesson?.video_url ?? null,
      lessonCurrentVideoSourceId: lesson?.video_source_id ?? null,
      lessonIsHidden: Boolean(lesson?.is_hidden_by_admin),
      lessonIsVideoHidden: Boolean(lesson?.is_video_hidden_by_admin),
      lessonModerationStatus: lesson?.admin_moderation_status ?? 'none',
      resourceId: row.resource_id ?? null,
      actorId: row.actor_id,
      actorRole: row.actor_role === 'super_admin' ? 'super_admin' : 'instructor',
      actorNameAr: actor?.full_name_ar || actor?.full_name_en || actor?.email || 'مستخدم',
      actorNameEn: actor?.full_name_en || actor?.full_name_ar || actor?.email || 'User',
      actorEmail: actor?.email ?? '',
      actionType: row.action_type,
      previousValue: (row.previous_value as Record<string, unknown> | null) ?? null,
      newValue: (row.new_value as Record<string, unknown> | null) ?? null,
      moderationStatus: (row.moderation_status as ContentModerationStatus) ?? 'published_awaiting_review',
      moderationReason: row.moderation_reason ?? null,
      notificationId: row.notification_id ?? null,
      reviewedBy: row.reviewed_by ?? null,
      reviewedAt: row.reviewed_at ?? null,
      createdAt: row.created_at,
    };
  });

  return { events, error: null };
}
