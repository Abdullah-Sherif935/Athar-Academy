-- =============================================================================
-- ATHAR ACADEMY — Migration 0023
-- Fix `rpc_instructor_publish_lesson_change` column alignment with live schema:
-- 1. `lessons.admin_moderation_status` keeps 'none' on normal publish (or
--    'correction_submitted' when moderated), while `content_moderation_events.moderation_status`
--    receives 'published_awaiting_review' (or 'correction_submitted').
-- 2. Insert into `content_moderation_events` using real columns (`module_id`,
--    `moderation_status`, `moderation_reason`, `notification_id`) instead of
--    the nonexistent `note` column.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_instructor_publish_lesson_change(
  p_lesson_id UUID,
  p_title_ar TEXT,
  p_title_en TEXT,
  p_short_desc_ar TEXT DEFAULT '',
  p_short_desc_en TEXT DEFAULT '',
  p_desc_ar TEXT DEFAULT '',
  p_desc_en TEXT DEFAULT '',
  p_lesson_type TEXT DEFAULT 'video',
  p_video_provider TEXT DEFAULT 'youtube',
  p_video_url TEXT DEFAULT NULL,
  p_video_source_id TEXT DEFAULT '',
  p_duration_minutes INTEGER DEFAULT 15,
  p_materials_note_ar TEXT DEFAULT '',
  p_materials_note_en TEXT DEFAULT '',
  p_is_preview BOOLEAN DEFAULT false,
  p_publish_immediately BOOLEAN DEFAULT true,
  p_poster_url TEXT DEFAULT NULL,
  p_video_ref TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_lesson public.lessons%ROWTYPE;
  v_course public.courses%ROWTYPE;
  v_inst_name_ar TEXT;
  v_inst_name_en TEXT;
  v_is_moderated BOOLEAN;
  v_action_type TEXT;
  v_lesson_mod_status TEXT;
  v_event_mod_status TEXT := 'published_awaiting_review';
  v_next_lesson_status TEXT;
  v_prev_json JSONB;
  v_new_json JSONB;
  v_notif_id UUID := NULL;
  v_event_id UUID := NULL;
  v_old_video TEXT;
  v_new_video TEXT;
  v_effective_ref TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_lesson FROM public.lessons WHERE id = p_lesson_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lesson not found.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = v_lesson.course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  IF NOT (private.is_super_admin() OR private.is_assigned_instructor(v_lesson.course_id)) THEN
    RAISE EXCEPTION 'Forbidden: you are not assigned to this course.';
  END IF;

  SELECT COALESCE(full_name_ar, full_name_en, email), COALESCE(full_name_en, full_name_ar, email)
  INTO v_inst_name_ar, v_inst_name_en
  FROM public.profiles
  WHERE id = v_uid;

  v_is_moderated := (
    v_lesson.is_hidden_by_admin = true
    OR v_lesson.is_video_hidden_by_admin = true
    OR v_lesson.admin_moderation_status IN ('hidden', 'video_hidden', 'correction_requested')
  );

  v_effective_ref := COALESCE(
    NULLIF(BTRIM(COALESCE(p_video_ref, '')), ''),
    NULLIF(BTRIM(COALESCE(p_video_source_id, '')), ''),
    NULLIF(BTRIM(COALESCE(p_video_url, '')), '')
  );

  v_old_video := COALESCE(NULLIF(v_lesson.video_url, ''), NULLIF(v_lesson.video_source_id, ''), 'none');
  v_new_video := COALESCE(NULLIF(BTRIM(COALESCE(p_video_url, '')), ''), NULLIF(BTRIM(COALESCE(p_video_source_id, '')), ''), 'none');

  v_prev_json := jsonb_build_object(
    'title_ar', v_lesson.title_ar,
    'title_en', v_lesson.title_en,
    'description_ar', v_lesson.description_ar,
    'description_en', v_lesson.description_en,
    'lesson_type', v_lesson.lesson_type,
    'video_provider', v_lesson.video_provider,
    'video_url', v_lesson.video_url,
    'video_source_id', v_lesson.video_source_id,
    'video_ref', v_lesson.video_ref,
    'poster_url', v_lesson.poster_url,
    'duration_minutes', v_lesson.duration_minutes,
    'status', v_lesson.status
  );

  v_new_json := jsonb_build_object(
    'title_ar', p_title_ar,
    'title_en', p_title_en,
    'description_ar', p_desc_ar,
    'description_en', p_desc_en,
    'lesson_type', p_lesson_type,
    'video_provider', p_video_provider,
    'video_url', p_video_url,
    'video_source_id', p_video_source_id,
    'video_ref', v_effective_ref,
    'poster_url', COALESCE(p_poster_url, v_lesson.poster_url),
    'duration_minutes', p_duration_minutes,
    'status', CASE WHEN p_publish_immediately AND v_course.status = 'published' THEN 'published' ELSE v_lesson.status END
  );

  IF v_is_moderated THEN
    v_action_type := 'correction_submitted';
    v_lesson_mod_status := 'correction_submitted';
    v_event_mod_status := 'correction_submitted';
    v_next_lesson_status := v_lesson.status;
  ELSIF v_course.status = 'published' AND p_publish_immediately THEN
    IF v_old_video IS DISTINCT FROM v_new_video THEN
      IF v_new_video = 'none' THEN
        v_action_type := 'video_removed';
      ELSIF v_old_video = 'none' THEN
        v_action_type := 'video_added';
      ELSE
        v_action_type := 'video_replaced';
      END IF;
    ELSE
      v_action_type := 'lesson_updated';
    END IF;
    v_lesson_mod_status := 'none';
    v_event_mod_status := 'published_awaiting_review';
    v_next_lesson_status := 'published';
  ELSE
    v_action_type := 'lesson_draft_saved';
    v_lesson_mod_status := COALESCE(v_lesson.admin_moderation_status, 'none');
    v_next_lesson_status := CASE WHEN v_course.status = 'published' THEN v_lesson.status ELSE 'draft' END;
  END IF;

  PERFORM set_config('app.moderation_rpc', 'on', true);

  UPDATE public.lessons
  SET
    title_ar = p_title_ar,
    title_en = p_title_en,
    short_description_ar = COALESCE(p_short_desc_ar, ''),
    short_description_en = COALESCE(p_short_desc_en, ''),
    description_ar = COALESCE(p_desc_ar, ''),
    description_en = COALESCE(p_desc_en, ''),
    lesson_type = COALESCE(p_lesson_type, 'video'),
    video_provider = COALESCE(p_video_provider, 'youtube'),
    video_url = p_video_url,
    video_source_id = COALESCE(p_video_source_id, ''),
    video_ref = v_effective_ref,
    poster_url = CASE
      WHEN p_poster_url IS NOT NULL THEN NULLIF(BTRIM(p_poster_url), '')
      ELSE poster_url
    END,
    duration_minutes = GREATEST(1, COALESCE(p_duration_minutes, 15)),
    materials_note_ar = COALESCE(p_materials_note_ar, ''),
    materials_note_en = COALESCE(p_materials_note_en, ''),
    is_preview = COALESCE(p_is_preview, false),
    status = v_next_lesson_status,
    admin_moderation_status = v_lesson_mod_status,
    updated_at = now()
  WHERE id = p_lesson_id;

  IF v_course.status = 'published' AND (p_publish_immediately OR v_is_moderated) THEN
    v_notif_id := private.notify_super_admins(
      CASE WHEN v_is_moderated THEN 'content_correction' ELSE 'content_update' END,
      CASE WHEN v_is_moderated THEN 'تصحيح محتوى بانتظار المراجعة' ELSE 'تحديث مباشر على كورس منشور' END,
      CASE WHEN v_is_moderated THEN 'Moderated Content Correction Submitted' ELSE 'Live Update on Published Course' END,
      format('قام %s بتحديث الدرس "%s" في الكورس "%s".', v_inst_name_ar, p_title_ar, v_course.title_ar),
      format('%s updated lesson "%s" in course "%s".', v_inst_name_en, p_title_en, v_course.title_en),
      '/admin/moderation'
    );

    INSERT INTO public.content_moderation_events (
      course_id,
      module_id,
      lesson_id,
      actor_id,
      actor_role,
      action_type,
      previous_value,
      new_value,
      moderation_status,
      moderation_reason,
      notification_id
    )
    VALUES (
      v_lesson.course_id,
      v_lesson.module_id,
      p_lesson_id,
      v_uid,
      CASE WHEN private.is_super_admin() THEN 'super_admin' ELSE 'instructor' END,
      v_action_type,
      v_prev_json,
      v_new_json,
      v_event_mod_status,
      CASE WHEN v_is_moderated THEN 'Instructor submitted correction for moderated lesson.' ELSE NULL END,
      v_notif_id
    )
    RETURNING id INTO v_event_id;
  END IF;

  RETURN jsonb_build_object(
    'lesson_id', p_lesson_id,
    'status', v_next_lesson_status,
    'action_type', v_action_type,
    'moderation_status', v_lesson_mod_status,
    'event_id', v_event_id,
    'notification_id', v_notif_id,
    'is_still_hidden', (v_lesson.is_hidden_by_admin OR v_lesson.is_video_hidden_by_admin)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT
) TO authenticated;
