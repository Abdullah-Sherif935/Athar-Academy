-- ============================================================================
-- ATHAR ACADEMY — Migration 0015 (WORKFLOW 04)
-- Post-Publication Instant Instructor Content Management, Server-Side Admin
-- Notifications, Content Moderation Audit Trail, Emergency Hide / Restore,
-- and Instructor Correction Workflow.
-- ============================================================================

-- 1. Add moderation columns to lessons & lesson_resources (preserving all data)
ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS is_hidden_by_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_video_hidden_by_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS admin_moderation_status TEXT NOT NULL DEFAULT 'none'
    CHECK (admin_moderation_status IN ('none', 'hidden', 'video_hidden', 'correction_requested', 'correction_submitted')),
  ADD COLUMN IF NOT EXISTS admin_moderation_reason TEXT,
  ADD COLUMN IF NOT EXISTS admin_moderated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_moderated_at TIMESTAMPTZ;

ALTER TABLE public.lesson_resources
  ADD COLUMN IF NOT EXISTS is_hidden_by_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS admin_moderation_reason TEXT,
  ADD COLUMN IF NOT EXISTS admin_moderated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_moderated_at TIMESTAMPTZ;

-- 2. Immutable / Append-only Content Moderation & Change Audit Table
CREATE TABLE IF NOT EXISTS public.content_moderation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  module_id UUID REFERENCES public.course_modules(id) ON DELETE SET NULL,
  lesson_id UUID REFERENCES public.lessons(id) ON DELETE SET NULL,
  resource_id UUID REFERENCES public.lesson_resources(id) ON DELETE SET NULL,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('instructor', 'super_admin')),
  action_type TEXT NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  moderation_status TEXT NOT NULL DEFAULT 'published_awaiting_review'
    CHECK (moderation_status IN (
      'published_awaiting_review',
      'reviewed_no_action',
      'hidden_by_admin',
      'correction_requested',
      'correction_submitted',
      'restored_by_admin'
    )),
  moderation_reason TEXT,
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_content_mod_events_course ON public.content_moderation_events (course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_mod_events_lesson ON public.content_moderation_events (lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_mod_events_status ON public.content_moderation_events (moderation_status, created_at DESC);

ALTER TABLE public.content_moderation_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS content_mod_events_select_scoped ON public.content_moderation_events;
CREATE POLICY content_mod_events_select_scoped
  ON public.content_moderation_events
  FOR SELECT
  TO authenticated
  USING (
    private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
  );

-- Direct INSERT/UPDATE/DELETE are intentionally denied via RLS (no write policies).
-- All writes occur exclusively through SECURITY DEFINER RPCs below.

-- 3. Strengthen RLS on lessons & lesson_resources so Admin-hidden items are
--    blocked at the database level for students (even via direct API requests)
DROP POLICY IF EXISTS lessons_select ON public.lessons;
CREATE POLICY lessons_select
  ON public.lessons
  FOR SELECT
  TO anon, authenticated
  USING (
    private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
    OR (
      status = 'published'
      AND is_hidden_by_admin = false
      AND private.is_active_student_in_course(course_id)
    )
    OR (
      status = 'published'
      AND is_hidden_by_admin = false
      AND is_preview = true
    )
  );

DROP POLICY IF EXISTS lesson_resources_select ON public.lesson_resources;
CREATE POLICY lesson_resources_select
  ON public.lesson_resources
  FOR SELECT
  TO anon, authenticated
  USING (
    private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
    OR (
      is_hidden_by_admin = false
      AND private.is_active_student_in_course(course_id)
      AND (
        lesson_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.lessons l
          WHERE l.id = lesson_resources.lesson_id
            AND l.status = 'published'
            AND l.is_hidden_by_admin = false
        )
      )
    )
  );

-- 4. Guard triggers: instructors CANNOT undo Admin moderation flags via direct UPDATE
CREATE OR REPLACE FUNCTION private.guard_lesson_admin_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('app.moderation_rpc', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT private.is_super_admin() THEN
    IF NEW.is_hidden_by_admin IS DISTINCT FROM OLD.is_hidden_by_admin
       OR NEW.is_video_hidden_by_admin IS DISTINCT FROM OLD.is_video_hidden_by_admin
       OR NEW.admin_moderation_status IS DISTINCT FROM OLD.admin_moderation_status
       OR NEW.admin_moderation_reason IS DISTINCT FROM OLD.admin_moderation_reason
       OR NEW.admin_moderated_by IS DISTINCT FROM OLD.admin_moderated_by
       OR NEW.admin_moderated_at IS DISTINCT FROM OLD.admin_moderated_at THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can modify admin moderation flags.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_lesson_admin_moderation ON public.lessons;
CREATE TRIGGER trg_guard_lesson_admin_moderation
  BEFORE UPDATE ON public.lessons
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_lesson_admin_moderation();

CREATE OR REPLACE FUNCTION private.guard_resource_admin_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT private.is_super_admin() THEN
    IF NEW.is_hidden_by_admin IS DISTINCT FROM OLD.is_hidden_by_admin
       OR NEW.admin_moderation_reason IS DISTINCT FROM OLD.admin_moderation_reason
       OR NEW.admin_moderated_by IS DISTINCT FROM OLD.admin_moderated_by
       OR NEW.admin_moderated_at IS DISTINCT FROM OLD.admin_moderated_at THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can modify resource moderation flags.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_resource_admin_moderation ON public.lesson_resources;
CREATE TRIGGER trg_guard_resource_admin_moderation
  BEFORE UPDATE ON public.lesson_resources
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_resource_admin_moderation();

-- 5. Server-side notification helpers (cannot be forged by clients)
CREATE OR REPLACE FUNCTION private.notify_super_admins(
  p_kind TEXT,
  p_title_ar TEXT,
  p_title_en TEXT,
  p_body_ar TEXT,
  p_body_en TEXT,
  p_target_path TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_notif_id UUID;
  v_first_id UUID := NULL;
BEGIN
  FOR v_admin_id IN
    SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role = 'super_admin'
      AND p.account_status = 'active'
  LOOP
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_admin_id, p_kind, p_title_ar, p_title_en, p_body_ar, p_body_en, p_target_path
    )
    RETURNING id INTO v_notif_id;

    IF v_first_id IS NULL THEN
      v_first_id := v_notif_id;
    END IF;
  END LOOP;

  RETURN v_first_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.notify_course_instructors(
  p_course_id UUID,
  p_kind TEXT,
  p_title_ar TEXT,
  p_title_en TEXT,
  p_body_ar TEXT,
  p_body_en TEXT,
  p_target_path TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inst_id UUID;
  v_notif_id UUID;
  v_first_id UUID := NULL;
BEGIN
  FOR v_inst_id IN
    SELECT ci.instructor_id
    FROM public.course_instructors ci
    JOIN public.profiles p ON p.id = ci.instructor_id
    WHERE ci.course_id = p_course_id
      AND p.account_status = 'active'
  LOOP
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_inst_id, p_kind, p_title_ar, p_title_en, p_body_ar, p_body_en, p_target_path
    )
    RETURNING id INTO v_notif_id;

    IF v_first_id IS NULL THEN
      v_first_id := v_notif_id;
    END IF;
  END LOOP;

  RETURN v_first_id;
END;
$$;

-- 6. RPC: Instructor instant-publish lesson update (or submit correction if Admin-moderated)
CREATE OR REPLACE FUNCTION public.rpc_instructor_publish_lesson_change(
  p_lesson_id UUID,
  p_title_ar TEXT,
  p_title_en TEXT,
  p_short_desc_ar TEXT DEFAULT '',
  p_short_desc_en TEXT DEFAULT '',
  p_desc_ar TEXT DEFAULT '',
  p_desc_en TEXT DEFAULT '',
  p_lesson_type TEXT DEFAULT 'video',
  p_video_provider TEXT DEFAULT 'youtube_unlisted',
  p_video_url TEXT DEFAULT NULL,
  p_video_source_id TEXT DEFAULT '',
  p_duration_minutes INTEGER DEFAULT 15,
  p_materials_note_ar TEXT DEFAULT '',
  p_materials_note_en TEXT DEFAULT '',
  p_is_preview BOOLEAN DEFAULT false,
  p_publish_immediately BOOLEAN DEFAULT true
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
  v_mod_status TEXT;
  v_next_lesson_status TEXT;
  v_prev_json JSONB;
  v_new_json JSONB;
  v_notif_id UUID := NULL;
  v_event_id UUID := NULL;
  v_old_video TEXT;
  v_new_video TEXT;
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
    'video_url', NULLIF(BTRIM(COALESCE(p_video_url, '')), ''),
    'video_source_id', BTRIM(COALESCE(p_video_source_id, '')),
    'duration_minutes', GREATEST(1, COALESCE(p_duration_minutes, 15))
  );

  -- Post-publication courses publish routine edits immediately unless draft requested
  IF v_course.status = 'published' AND p_publish_immediately THEN
    v_next_lesson_status := 'published';
  ELSE
    v_next_lesson_status := CASE WHEN p_publish_immediately THEN v_lesson.status ELSE 'draft' END;
  END IF;

  -- Perform update: for moderated lessons, keep hidden flags intact and mark correction_submitted
  IF v_is_moderated AND NOT private.is_super_admin() THEN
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
      video_provider = COALESCE(p_video_provider, 'youtube_unlisted'),
      video_url = NULLIF(BTRIM(COALESCE(p_video_url, '')), ''),
      video_source_id = BTRIM(COALESCE(p_video_source_id, '')),
      duration_minutes = GREATEST(1, COALESCE(p_duration_minutes, 15)),
      materials_note_ar = COALESCE(p_materials_note_ar, ''),
      materials_note_en = COALESCE(p_materials_note_en, ''),
      is_preview = COALESCE(p_is_preview, false),
      admin_moderation_status = 'correction_submitted',
      updated_at = now()
    WHERE id = p_lesson_id;

    v_action_type := 'instructor_correction_submitted';
    v_mod_status := 'correction_submitted';
  ELSE
    UPDATE public.lessons
    SET
      title_ar = p_title_ar,
      title_en = p_title_en,
      short_description_ar = COALESCE(p_short_desc_ar, ''),
      short_description_en = COALESCE(p_short_desc_en, ''),
      description_ar = COALESCE(p_desc_ar, ''),
      description_en = COALESCE(p_desc_en, ''),
      lesson_type = COALESCE(p_lesson_type, 'video'),
      video_provider = COALESCE(p_video_provider, 'youtube_unlisted'),
      video_url = NULLIF(BTRIM(COALESCE(p_video_url, '')), ''),
      video_source_id = BTRIM(COALESCE(p_video_source_id, '')),
      duration_minutes = GREATEST(1, COALESCE(p_duration_minutes, 15)),
      materials_note_ar = COALESCE(p_materials_note_ar, ''),
      materials_note_en = COALESCE(p_materials_note_en, ''),
      is_preview = COALESCE(p_is_preview, false),
      status = v_next_lesson_status,
      updated_at = now()
    WHERE id = p_lesson_id;

    IF v_old_video IS DISTINCT FROM v_new_video THEN
      v_action_type := CASE WHEN v_new_video = 'none' THEN 'video_removed' ELSE 'video_url_changed' END;
    ELSE
      v_action_type := 'lesson_updated';
    END IF;
    v_mod_status := 'published_awaiting_review';
  END IF;

  -- Notify Super Admin & record audit event for published courses (or correction submissions)
  IF v_course.status = 'published' OR v_is_moderated THEN
    IF v_action_type = 'instructor_correction_submitted' THEN
      v_notif_id := private.notify_super_admins(
        'moderation',
        'تصحيح محتوى جاهز للمراجعة: ' || v_course.code,
        'Instructor Correction Ready for Review: ' || v_course.code,
        'أرسل المدرب ' || v_inst_name_ar || ' تصحيحًا للدرس "' || p_title_ar || '" (' || v_course.title_ar || '). الفيديو السابق: ' || v_old_video || ' ← الجديد: ' || v_new_video,
        'Instructor ' || v_inst_name_en || ' submitted a correction for lesson "' || p_title_en || '" (' || v_course.title_en || '). Previous video: ' || v_old_video || ' -> New: ' || v_new_video,
        '/admin/moderation'
      );
    ELSIF v_action_type IN ('video_url_changed', 'video_removed') THEN
      v_notif_id := private.notify_super_admins(
        'content_change',
        'تحديث فيديو في دورة منشورة: ' || v_course.code,
        'Video Updated in Published Course: ' || v_course.code,
        'حدّث المدرب ' || v_inst_name_ar || ' فيديو الدرس "' || p_title_ar || '" في دورة "' || v_course.title_ar || '". السابق: ' || v_old_video || ' ← الجديد: ' || v_new_video,
        'Instructor ' || v_inst_name_en || ' updated video on lesson "' || p_title_en || '" (' || v_course.title_en || '). Previous: ' || v_old_video || ' -> New: ' || v_new_video,
        '/admin/moderation'
      );
    ELSE
      v_notif_id := private.notify_super_admins(
        'content_change',
        'تحديث درس في دورة منشورة: ' || v_course.code,
        'Lesson Updated in Published Course: ' || v_course.code,
        'حدّث المدرب ' || v_inst_name_ar || ' الدرس "' || p_title_ar || '" في دورة "' || v_course.title_ar || '" وتم النشر فورًا.',
        'Instructor ' || v_inst_name_en || ' updated lesson "' || p_title_en || '" in "' || v_course.title_en || '" (published immediately).',
        '/admin/moderation'
      );
    END IF;

    INSERT INTO public.content_moderation_events (
      course_id, module_id, lesson_id, actor_id, actor_role,
      action_type, previous_value, new_value, moderation_status, notification_id
    )
    VALUES (
      v_lesson.course_id,
      v_lesson.module_id,
      v_lesson.id,
      v_uid,
      CASE WHEN private.is_super_admin() THEN 'super_admin' ELSE 'instructor' END,
      v_action_type,
      v_prev_json,
      v_new_json,
      v_mod_status,
      v_notif_id
    )
    RETURNING id INTO v_event_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'lesson_id', p_lesson_id,
    'status', v_next_lesson_status,
    'action_type', v_action_type,
    'moderation_status', v_mod_status,
    'event_id', v_event_id,
    'notification_id', v_notif_id,
    'is_still_hidden', v_is_moderated
  );
END;
$$;

-- 7. RPC: Log & notify Super Admin for module/lesson/resource structural changes
CREATE OR REPLACE FUNCTION public.rpc_instructor_log_content_change(
  p_course_id UUID,
  p_action_type TEXT,
  p_module_id UUID DEFAULT NULL,
  p_lesson_id UUID DEFAULT NULL,
  p_resource_id UUID DEFAULT NULL,
  p_previous_value JSONB DEFAULT NULL,
  p_new_value JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_course public.courses%ROWTYPE;
  v_inst_name_ar TEXT;
  v_inst_name_en TEXT;
  v_notif_id UUID;
  v_event_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (private.is_super_admin() OR private.is_assigned_instructor(p_course_id)) THEN
    RAISE EXCEPTION 'Forbidden: you are not assigned to this course.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  -- Only create moderation notifications for published courses
  IF v_course.status <> 'published' THEN
    RETURN jsonb_build_object('ok', true, 'skipped', true, 'reason', 'course_not_published');
  END IF;

  SELECT COALESCE(full_name_ar, full_name_en, email), COALESCE(full_name_en, full_name_ar, email)
  INTO v_inst_name_ar, v_inst_name_en
  FROM public.profiles
  WHERE id = v_uid;

  v_notif_id := private.notify_super_admins(
    'content_change',
    'تحديث محتوى (' || p_action_type || '): ' || v_course.code,
    'Published Content Change (' || p_action_type || '): ' || v_course.code,
    'نفّذ المدرب ' || v_inst_name_ar || ' إجراء (' || p_action_type || ') في دورة "' || v_course.title_ar || '" وتم النشر فورًا.',
    'Instructor ' || v_inst_name_en || ' performed "' || p_action_type || '" in "' || v_course.title_en || '" (published immediately).',
    '/admin/moderation'
  );

  INSERT INTO public.content_moderation_events (
    course_id, module_id, lesson_id, resource_id, actor_id, actor_role,
    action_type, previous_value, new_value, moderation_status, notification_id
  )
  VALUES (
    p_course_id,
    p_module_id,
    p_lesson_id,
    p_resource_id,
    v_uid,
    CASE WHEN private.is_super_admin() THEN 'super_admin' ELSE 'instructor' END,
    p_action_type,
    p_previous_value,
    p_new_value,
    'published_awaiting_review',
    v_notif_id
  )
  RETURNING id INTO v_event_id;

  RETURN jsonb_build_object('ok', true, 'event_id', v_event_id, 'notification_id', v_notif_id);
END;
$$;

-- 8. RPC: Super Admin Emergency Moderation (Hide Lesson/Video/Resource, Request Correction, Mark Reviewed, Restore)
CREATE OR REPLACE FUNCTION public.rpc_admin_moderate_content(
  p_action TEXT,
  p_course_id UUID,
  p_lesson_id UUID DEFAULT NULL,
  p_resource_id UUID DEFAULT NULL,
  p_event_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_course public.courses%ROWTYPE;
  v_lesson public.lessons%ROWTYPE;
  v_resource public.lesson_resources%ROWTYPE;
  v_reason TEXT := BTRIM(COALESCE(p_reason, ''));
  v_notif_id UUID := NULL;
  v_new_event_id UUID := NULL;
  v_prev_json JSONB := '{}'::jsonb;
  v_new_json JSONB := '{}'::jsonb;
  v_mod_status TEXT;
BEGIN
  IF v_uid IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin authorization required.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  IF p_action <> 'mark_reviewed' AND v_reason = '' THEN
    RAISE EXCEPTION 'A mandatory moderation reason is required for action %.', p_action;
  END IF;

  IF p_action = 'mark_reviewed' THEN
    IF p_event_id IS NOT NULL THEN
      UPDATE public.content_moderation_events
      SET moderation_status = 'reviewed_no_action',
          reviewed_by = v_uid,
          reviewed_at = now(),
          moderation_reason = NULLIF(v_reason, '')
      WHERE id = p_event_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'action', p_action, 'event_id', p_event_id);
  END IF;

  IF p_lesson_id IS NOT NULL THEN
    SELECT * INTO v_lesson FROM public.lessons WHERE id = p_lesson_id AND course_id = p_course_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lesson not found in specified course.';
    END IF;
    v_prev_json := jsonb_build_object(
      'lesson_title_en', v_lesson.title_en,
      'is_hidden_by_admin', v_lesson.is_hidden_by_admin,
      'is_video_hidden_by_admin', v_lesson.is_video_hidden_by_admin,
      'video_url', v_lesson.video_url,
      'video_source_id', v_lesson.video_source_id,
      'admin_moderation_status', v_lesson.admin_moderation_status
    );
  END IF;

  IF p_resource_id IS NOT NULL THEN
    SELECT * INTO v_resource FROM public.lesson_resources WHERE id = p_resource_id AND course_id = p_course_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Resource not found in specified course.';
    END IF;
    v_prev_json := jsonb_build_object(
      'resource_title_en', v_resource.title_en,
      'is_hidden_by_admin', v_resource.is_hidden_by_admin,
      'storage_path', v_resource.storage_path
    );
  END IF;

  IF p_action = 'hide_lesson' THEN
    UPDATE public.lessons
    SET is_hidden_by_admin = true,
        admin_moderation_status = 'hidden',
        admin_moderation_reason = v_reason,
        admin_moderated_by = v_uid,
        admin_moderated_at = now(),
        updated_at = now()
    WHERE id = p_lesson_id;

    v_mod_status := 'hidden_by_admin';
    v_new_json := jsonb_build_object('is_hidden_by_admin', true, 'admin_moderation_status', 'hidden');

    v_notif_id := private.notify_course_instructors(
      p_course_id,
      'moderation',
      'إخفاء درس بواسطة الإدارة: ' || v_course.code,
      'Lesson Hidden by Admin: ' || v_course.code,
      'أخفت الإدارة الدرس "' || COALESCE(v_lesson.title_ar, '') || '". السبب: ' || v_reason || ' — يرجى تعديله وإعادة إرساله للمراجعة.',
      'Admin hid lesson "' || COALESCE(v_lesson.title_en, '') || '". Reason: ' || v_reason || ' — please revise and submit a correction.',
      '/instructor/courses/' || v_course.slug || '/lessons/' || p_lesson_id::text
    );

  ELSIF p_action = 'hide_video' THEN
    UPDATE public.lessons
    SET is_video_hidden_by_admin = true,
        admin_moderation_status = 'video_hidden',
        admin_moderation_reason = v_reason,
        admin_moderated_by = v_uid,
        admin_moderated_at = now(),
        updated_at = now()
    WHERE id = p_lesson_id;

    v_mod_status := 'hidden_by_admin';
    v_new_json := jsonb_build_object('is_video_hidden_by_admin', true, 'admin_moderation_status', 'video_hidden', 'video_url', v_lesson.video_url);

    v_notif_id := private.notify_course_instructors(
      p_course_id,
      'moderation',
      'إخفاء فيديو درس بواسطة الإدارة: ' || v_course.code,
      'Lesson Video Hidden by Admin: ' || v_course.code,
      'أخفت الإدارة فيديو الدرس "' || COALESCE(v_lesson.title_ar, '') || '". السبب: ' || v_reason || ' — يرجى استبدال رابط الفيديو وإرسال التصحيح.',
      'Admin hid the video on lesson "' || COALESCE(v_lesson.title_en, '') || '". Reason: ' || v_reason || ' — please update the video URL and submit a correction.',
      '/instructor/courses/' || v_course.slug || '/lessons/' || p_lesson_id::text
    );

  ELSIF p_action = 'hide_resource' THEN
    UPDATE public.lesson_resources
    SET is_hidden_by_admin = true,
        admin_moderation_reason = v_reason,
        admin_moderated_by = v_uid,
        admin_moderated_at = now()
    WHERE id = p_resource_id;

    v_mod_status := 'hidden_by_admin';
    v_new_json := jsonb_build_object('is_hidden_by_admin', true);

    v_notif_id := private.notify_course_instructors(
      p_course_id,
      'moderation',
      'إخفاء مرفق بواسطة الإدارة: ' || v_course.code,
      'Resource Hidden by Admin: ' || v_course.code,
      'أخفت الإدارة المرفق "' || COALESCE(v_resource.title_ar, '') || '". السبب: ' || v_reason,
      'Admin hid resource "' || COALESCE(v_resource.title_en, '') || '". Reason: ' || v_reason,
      '/instructor/courses/' || v_course.slug || '/curriculum'
    );

  ELSIF p_action = 'request_correction' THEN
    IF p_lesson_id IS NOT NULL THEN
      UPDATE public.lessons
      SET admin_moderation_status = 'correction_requested',
          admin_moderation_reason = v_reason,
          admin_moderated_by = v_uid,
          admin_moderated_at = now(),
          updated_at = now()
      WHERE id = p_lesson_id;
    END IF;

    v_mod_status := 'correction_requested';
    v_new_json := jsonb_build_object('admin_moderation_status', 'correction_requested');

    v_notif_id := private.notify_course_instructors(
      p_course_id,
      'moderation',
      'طلب تعديل محتوى من الإدارة: ' || v_course.code,
      'Admin Requested Content Correction: ' || v_course.code,
      'طلبت الإدارة تعديل الدرس "' || COALESCE(v_lesson.title_ar, '') || '". السبب: ' || v_reason,
      'Admin requested a correction for lesson "' || COALESCE(v_lesson.title_en, '') || '". Reason: ' || v_reason,
      CASE WHEN p_lesson_id IS NOT NULL
        THEN '/instructor/courses/' || v_course.slug || '/lessons/' || p_lesson_id::text
        ELSE '/instructor/courses/' || v_course.slug || '/curriculum'
      END
    );

  ELSIF p_action = 'restore_content' THEN
    IF p_lesson_id IS NOT NULL THEN
      UPDATE public.lessons
      SET is_hidden_by_admin = false,
          is_video_hidden_by_admin = false,
          admin_moderation_status = 'none',
          admin_moderation_reason = NULL,
          admin_moderated_by = v_uid,
          admin_moderated_at = now(),
          status = 'published',
          updated_at = now()
      WHERE id = p_lesson_id;
    END IF;

    IF p_resource_id IS NOT NULL THEN
      UPDATE public.lesson_resources
      SET is_hidden_by_admin = false,
          admin_moderation_reason = NULL,
          admin_moderated_by = v_uid,
          admin_moderated_at = now()
      WHERE id = p_resource_id;
    END IF;

    v_mod_status := 'restored_by_admin';
    v_new_json := jsonb_build_object('is_hidden_by_admin', false, 'is_video_hidden_by_admin', false, 'admin_moderation_status', 'none');

    v_notif_id := private.notify_course_instructors(
      p_course_id,
      'moderation',
      'تمت استعادة المحتوى بواسطة الإدارة: ' || v_course.code,
      'Content Restored by Admin: ' || v_course.code,
      'راجعت الإدارة وأعادت نشر المحتوى في دورة "' || v_course.title_ar || '". ملاحظة: ' || v_reason,
      'Admin reviewed and restored the content in "' || v_course.title_en || '". Note: ' || v_reason,
      CASE WHEN p_lesson_id IS NOT NULL
        THEN '/instructor/courses/' || v_course.slug || '/lessons/' || p_lesson_id::text
        ELSE '/instructor/courses/' || v_course.slug || '/curriculum'
      END
    );

  ELSE
    RAISE EXCEPTION 'Unsupported moderation action: %', p_action;
  END IF;

  IF p_event_id IS NOT NULL THEN
    UPDATE public.content_moderation_events
    SET moderation_status = v_mod_status,
        moderation_reason = v_reason,
        reviewed_by = v_uid,
        reviewed_at = now()
    WHERE id = p_event_id;
  END IF;

  INSERT INTO public.content_moderation_events (
    course_id, module_id, lesson_id, resource_id, actor_id, actor_role,
    action_type, previous_value, new_value, moderation_status, moderation_reason,
    notification_id, reviewed_by, reviewed_at
  )
  VALUES (
    p_course_id,
    v_lesson.module_id,
    p_lesson_id,
    p_resource_id,
    v_uid,
    'super_admin',
    'admin_' || p_action,
    v_prev_json,
    v_new_json,
    v_mod_status,
    v_reason,
    v_notif_id,
    v_uid,
    now()
  )
  RETURNING id INTO v_new_event_id;

  RETURN jsonb_build_object(
    'ok', true,
    'action', p_action,
    'moderation_status', v_mod_status,
    'event_id', v_new_event_id,
    'notification_id', v_notif_id
  );
END;
$$;

-- 9. Lock down RPC privileges (revoke PUBLIC & anon, grant authenticated & service_role)
REVOKE ALL ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_instructor_log_content_change(
  UUID, TEXT, UUID, UUID, UUID, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_log_content_change(
  UUID, TEXT, UUID, UUID, UUID, JSONB, JSONB
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_moderate_content(
  TEXT, UUID, UUID, UUID, UUID, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_moderate_content(
  TEXT, UUID, UUID, UUID, UUID, TEXT
) TO authenticated, service_role;
