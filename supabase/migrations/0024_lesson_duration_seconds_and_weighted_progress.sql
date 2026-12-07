-- =============================================================================
-- ATHAR ACADEMY — Migration 0024
-- 1. Add exact `duration_seconds` column to `public.lessons` and
--    `public.lesson_revisions` (backfilled from `duration_minutes * 60`).
-- 2. Upgrade `rpc_instructor_publish_lesson_change` to accept & persist
--    `p_duration_seconds` (dropping legacy 18-arg signature to avoid PGRST203).
-- 3. Upgrade `rpc_approve_lesson_revision` to carry over `duration_seconds`.
-- 4. Upgrade `rpc_calculate_course_progress` to calculate duration-weighted
--    completion percentage (longer lessons carry proportionally higher weight).
-- =============================================================================

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER NOT NULL DEFAULT 0
  CHECK (duration_seconds >= 0);

UPDATE public.lessons
SET duration_seconds = GREATEST(0, COALESCE(duration_minutes, 0) * 60)
WHERE duration_seconds = 0 AND COALESCE(duration_minutes, 0) > 0;

ALTER TABLE public.lesson_revisions
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER NOT NULL DEFAULT 0
  CHECK (duration_seconds >= 0);

UPDATE public.lesson_revisions
SET duration_seconds = GREATEST(0, COALESCE(duration_minutes, 0) * 60)
WHERE duration_seconds = 0 AND COALESCE(duration_minutes, 0) > 0;

-- Drop legacy 18-parameter signature so PostgREST resolves strictly 1 function
DROP FUNCTION IF EXISTS public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT
);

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
  p_video_ref TEXT DEFAULT NULL,
  p_duration_seconds INTEGER DEFAULT NULL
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
  v_effective_duration_seconds INTEGER;
  v_effective_duration_minutes INTEGER;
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

  v_effective_duration_seconds := CASE
    WHEN p_duration_seconds IS NOT NULL AND p_duration_seconds > 0 THEN p_duration_seconds
    ELSE GREATEST(1, COALESCE(p_duration_minutes, 15)) * 60
  END;

  v_effective_duration_minutes := GREATEST(1, CEIL(v_effective_duration_seconds / 60.0)::INTEGER);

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
    'duration_seconds', v_lesson.duration_seconds,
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
    'duration_minutes', v_effective_duration_minutes,
    'duration_seconds', v_effective_duration_seconds,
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
    duration_minutes = v_effective_duration_minutes,
    duration_seconds = v_effective_duration_seconds,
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
    'duration_seconds', v_effective_duration_seconds,
    'duration_minutes', v_effective_duration_minutes,
    'event_id', v_event_id,
    'notification_id', v_notif_id,
    'is_still_hidden', (v_lesson.is_hidden_by_admin OR v_lesson.is_video_hidden_by_admin)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER
) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_approve_lesson_revision(p_revision_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_rev record;
  v_dur_sec integer;
BEGIN
  IF NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin authorization required';
  END IF;

  SELECT * INTO v_rev FROM public.lesson_revisions WHERE id = p_revision_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Revision not found'; END IF;

  v_dur_sec := CASE
    WHEN COALESCE(v_rev.duration_seconds, 0) > 0 THEN v_rev.duration_seconds
    ELSE GREATEST(1, COALESCE(v_rev.duration_minutes, 15)) * 60
  END;

  UPDATE public.lessons
  SET
    title_ar = v_rev.title_ar,
    title_en = v_rev.title_en,
    short_description_ar = v_rev.short_description_ar,
    short_description_en = v_rev.short_description_en,
    description_ar = v_rev.description_ar,
    description_en = v_rev.description_en,
    lesson_type = v_rev.lesson_type,
    video_provider = v_rev.video_provider,
    video_url = v_rev.video_url,
    video_source_id = v_rev.video_source_id,
    duration_minutes = GREATEST(1, CEIL(v_dur_sec / 60.0)::integer),
    duration_seconds = v_dur_sec,
    materials_note_ar = v_rev.materials_note_ar,
    materials_note_en = v_rev.materials_note_en,
    is_preview = v_rev.is_preview,
    status = 'published',
    rejection_reason = NULL,
    updated_at = now()
  WHERE id = v_rev.lesson_id;

  UPDATE public.lesson_revisions
  SET status = 'approved', reviewed_by = v_uid, updated_at = now()
  WHERE id = p_revision_id;
END;
$$;

-- Duration-weighted course completion percentage
CREATE OR REPLACE FUNCTION public.rpc_calculate_course_progress(p_course_id uuid)
RETURNS TABLE(completed_count integer, total_count integer, percent integer)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH published_lessons AS (
    SELECT
      id,
      CASE
        WHEN COALESCE(duration_seconds, 0) > 0 THEN duration_seconds
        WHEN COALESCE(duration_minutes, 0) > 0 THEN duration_minutes * 60
        ELSE 60
      END AS weight_seconds
    FROM public.lessons
    WHERE course_id = p_course_id
      AND status = 'published'
      AND COALESCE(is_hidden_by_admin, false) = false
  ),
  completed AS (
    SELECT pl.id, pl.weight_seconds
    FROM public.lesson_progress lp
    JOIN published_lessons pl ON pl.id = lp.lesson_id
    WHERE lp.student_id = (SELECT auth.uid())
      AND lp.is_completed = true
  ),
  totals AS (
    SELECT
      (SELECT count(*)::integer FROM completed) AS completed_count,
      (SELECT count(*)::integer FROM published_lessons) AS total_count,
      COALESCE((SELECT sum(weight_seconds) FROM completed), 0)::numeric AS completed_weight,
      COALESCE((SELECT sum(weight_seconds) FROM published_lessons), 0)::numeric AS total_weight
  )
  SELECT
    completed_count,
    total_count,
    CASE
      WHEN total_count = 0 THEN 0
      WHEN completed_count >= total_count THEN 100
      WHEN completed_count = 0 THEN 0
      WHEN total_weight <= 0 THEN round((completed_count::numeric / total_count::numeric) * 100)::integer
      ELSE LEAST(99, GREATEST(1, round((completed_weight / total_weight) * 100)::integer))
    END AS percent
  FROM totals;
$$;
