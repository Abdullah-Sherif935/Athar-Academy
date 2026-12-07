-- =============================================================================
-- ATHAR ACADEMY — Migration 0028
-- Comprehensive P0 Security Hardening, RLS Tightening, Rate Limiting,
-- Missing FK Indexes & Lightweight Public Catalog RPC
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. CRITICAL-1: Guard protected columns on public.courses against non-admin
--    direct PATCH/UPDATE (prevents instructor self-publishing & featured forgery)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_course_admin_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('app.course_workflow_rpc', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_super_admin() THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
       OR NEW.featured IS DISTINCT FROM OLD.featured
       OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.code IS DISTINCT FROM OLD.code
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin or authorized workflow RPCs can modify protected course fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_course_admin_fields ON public.courses;
CREATE TRIGGER trg_guard_course_admin_fields
  BEFORE UPDATE ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_course_admin_fields();

-- Update rpc_instructor_submit_course_for_review to set transaction-local workflow flag
CREATE OR REPLACE FUNCTION public.rpc_instructor_submit_course_for_review(p_course_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_course record;
  v_mod_count integer;
  v_lesson_count integer;
  v_admin record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (private.can_confirm_payment(p_course_id) OR private.is_super_admin()) THEN
    RAISE EXCEPTION 'Only the Lead Instructor or Super Admin can submit this course for approval';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found';
  END IF;

  IF v_course.is_suspended THEN
    RAISE EXCEPTION 'Suspended courses cannot be submitted';
  END IF;

  SELECT count(*) INTO v_mod_count FROM public.course_modules WHERE course_id = p_course_id;
  SELECT count(*) INTO v_lesson_count FROM public.lessons WHERE course_id = p_course_id;

  IF v_mod_count < 1 OR v_lesson_count < 1 THEN
    RAISE EXCEPTION 'Course must contain at least 1 module and 1 lesson before submission';
  END IF;

  PERFORM set_config('app.course_workflow_rpc', 'on', true);

  UPDATE public.courses
  SET status = 'pending_approval',
      rejection_reason = NULL,
      updated_at = now()
  WHERE id = p_course_id;

  FOR v_admin IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role = 'super_admin' AND p.account_status = 'active'
  LOOP
    INSERT INTO public.notifications (user_id, kind, title_ar, title_en, body_ar, body_en, target_path)
    VALUES (
      v_admin.user_id,
      'update',
      'دورة جديدة بانتظار الاعتماد',
      'New Course Pending Approval',
      format('أرسل المدرب دورة "%s" للمراجعة والاعتماد.', v_course.title_ar),
      format('An instructor submitted "%s" for Admin review and approval.', v_course.title_en),
      '/admin/approvals'
    );
  END LOOP;

  INSERT INTO public.admin_audit_events (actor_id, target_user_id, course_id, action_type, metadata)
  VALUES (
    v_uid, v_uid, p_course_id, 'course_submitted_for_approval',
    jsonb_build_object('modules_count', v_mod_count, 'lessons_count', v_lesson_count)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. CRITICAL-2: Close direct client writes to public.lesson_progress and
--    harden rpc_upsert_lesson_progress with published/visible check + wall-clock cap
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "lesson_progress_student_own" ON public.lesson_progress;
DROP POLICY IF EXISTS "lesson_progress_student_select_own" ON public.lesson_progress;
CREATE POLICY "lesson_progress_student_select_own"
  ON public.lesson_progress FOR SELECT
  TO authenticated
  USING (
    student_id = (SELECT auth.uid())
    AND private.is_active_student_in_course(course_id)
  );

CREATE OR REPLACE FUNCTION public.rpc_upsert_lesson_progress(
  p_course_id uuid,
  p_lesson_id uuid,
  p_is_completed boolean DEFAULT NULL::boolean,
  p_playback_seconds integer DEFAULT NULL::integer,
  p_notes text DEFAULT NULL::text,
  p_watched_seconds integer DEFAULT NULL::integer,
  p_watched_ranges jsonb DEFAULT NULL::jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lesson public.lessons%ROWTYPE;
  v_existing public.lesson_progress%ROWTYPE;
  v_has_existing boolean := false;
  v_total_seconds integer := 60;
  v_requires_video boolean := false;
  v_merged_ranges jsonb := '[]'::jsonb;
  v_merged_seconds integer := 0;
  v_prev_watched integer := 0;
  v_max_gain integer := 20;
  v_raw_next_watched integer := 0;
  v_next_watched_seconds integer := 0;
  v_final_ranges jsonb := '[]'::jsonb;
  v_next_watch_percent integer := 0;
  v_next_completed boolean := false;
  v_pct integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_student_in_course(p_course_id) THEN
    RAISE EXCEPTION 'Active course enrollment required';
  END IF;

  SELECT * INTO v_lesson
  FROM public.lessons
  WHERE id = p_lesson_id
    AND course_id = p_course_id
    AND status = 'published'
    AND COALESCE(is_hidden_by_admin, false) = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Published lesson not found in this course';
  END IF;

  v_total_seconds := CASE
    WHEN COALESCE(v_lesson.duration_seconds, 0) > 0 THEN v_lesson.duration_seconds
    WHEN COALESCE(v_lesson.duration_minutes, 0) > 0 THEN v_lesson.duration_minutes * 60
    ELSE 60
  END;

  v_requires_video := (
    COALESCE(v_lesson.lesson_type, 'video') <> 'reading'
    AND COALESCE(v_lesson.is_video_hidden_by_admin, false) = false
    AND (
      NULLIF(BTRIM(COALESCE(v_lesson.video_ref, '')), '') IS NOT NULL
      OR NULLIF(BTRIM(COALESCE(v_lesson.video_source_id, '')), '') IS NOT NULL
      OR NULLIF(BTRIM(COALESCE(v_lesson.video_url, '')), '') IS NOT NULL
    )
  );

  SELECT * INTO v_existing
  FROM public.lesson_progress
  WHERE student_id = v_uid AND lesson_id = p_lesson_id
  FOR UPDATE;
  v_has_existing := FOUND;

  v_prev_watched := CASE WHEN v_has_existing THEN COALESCE(v_existing.watched_seconds, 0) ELSE 0 END;

  -- Wall-clock anti-cheat cap: allow up to 2.5x elapsed wall-clock time (minimum 20s window)
  -- so legitimate 2x playback works smoothly while 1-second forged jumps are blocked.
  v_max_gain := GREATEST(
    20,
    CEIL(
      EXTRACT(
        EPOCH FROM (now() - COALESCE(v_existing.last_accessed_at, now() - interval '20 seconds'))
      ) * 2.5
    )::integer
  );

  SELECT m.merged_ranges, m.total_seconds
  INTO v_merged_ranges, v_merged_seconds
  FROM private.merge_watched_ranges(
    CASE WHEN v_has_existing THEN v_existing.watched_ranges ELSE '[]'::jsonb END,
    p_watched_ranges,
    v_total_seconds
  ) AS m;

  v_raw_next_watched := LEAST(
    v_total_seconds,
    GREATEST(
      v_prev_watched,
      COALESCE(v_merged_seconds, 0),
      CASE
        WHEN p_watched_ranges IS NULL AND p_watched_seconds IS NOT NULL
        THEN GREATEST(0, p_watched_seconds)
        ELSE 0
      END
    )
  );

  v_next_watched_seconds := LEAST(
    v_total_seconds,
    v_prev_watched + v_max_gain,
    v_raw_next_watched
  );

  -- Only persist incoming ranges when they do not exceed the wall-clock cap
  IF COALESCE(v_merged_seconds, 0) <= v_prev_watched + v_max_gain THEN
    v_final_ranges := v_merged_ranges;
  ELSE
    v_final_ranges := CASE WHEN v_has_existing THEN COALESCE(v_existing.watched_ranges, '[]'::jsonb) ELSE '[]'::jsonb END;
  END IF;

  v_next_watch_percent := LEAST(
    100,
    GREATEST(
      0,
      round((v_next_watched_seconds::numeric / GREATEST(1, v_total_seconds)::numeric) * 100)::integer
    )
  );

  v_next_completed := COALESCE(
    p_is_completed,
    CASE WHEN v_has_existing THEN v_existing.is_completed ELSE false END
  );

  IF p_is_completed IS TRUE AND v_requires_video AND v_next_watch_percent < 90 THEN
    RAISE EXCEPTION 'يجب مشاهدة 90%% على الأقل من فيديو الدرس قبل إتمامه (تمت مشاهدة %s%% فقط).',
      v_next_watch_percent
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.lesson_progress (
    student_id,
    course_id,
    lesson_id,
    is_completed,
    completed_at,
    playback_position_seconds,
    watched_seconds,
    watched_ranges,
    watch_percent,
    notes,
    last_accessed_at
  )
  VALUES (
    v_uid,
    p_course_id,
    p_lesson_id,
    v_next_completed,
    CASE WHEN v_next_completed THEN now() ELSE NULL END,
    GREATEST(0, COALESCE(p_playback_seconds, 0)),
    v_next_watched_seconds,
    v_final_ranges,
    v_next_watch_percent,
    COALESCE(p_notes, ''),
    now()
  )
  ON CONFLICT (student_id, lesson_id) DO UPDATE SET
    course_id = p_course_id,
    is_completed = v_next_completed,
    completed_at = CASE
      WHEN p_is_completed IS TRUE THEN COALESCE(public.lesson_progress.completed_at, now())
      WHEN p_is_completed IS FALSE THEN NULL
      ELSE public.lesson_progress.completed_at
    END,
    playback_position_seconds = CASE
      WHEN p_playback_seconds IS NOT NULL THEN GREATEST(0, p_playback_seconds)
      ELSE public.lesson_progress.playback_position_seconds
    END,
    watched_seconds = v_next_watched_seconds,
    watched_ranges = v_final_ranges,
    watch_percent = v_next_watch_percent,
    notes = COALESCE(p_notes, public.lesson_progress.notes),
    last_accessed_at = now();

  SELECT percent INTO v_pct FROM public.rpc_calculate_course_progress(p_course_id);
  RETURN COALESCE(v_pct, 0);
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. HIGH-1: Prevent public PII (profiles.email) leakage to anon & tighten
--    instructor access to historical/cancelled student profiles
-- -----------------------------------------------------------------------------
-- Column-level SELECT restriction for anon (keeps lmsService.ts guest catalog
-- working seamlessly since it only selects id, full_name_ar, full_name_en,
-- initials, account_status, while blocking anon access to email/preferences).
REVOKE SELECT ON public.profiles FROM anon;
GRANT SELECT (id, full_name_ar, full_name_en, initials, avatar_url, bio_ar, bio_en, account_status)
  ON public.profiles TO anon;

-- Non-PII public instructor directory view (security_invoker = true to avoid definer view warnings)
CREATE OR REPLACE VIEW public.public_instructor_directory
WITH (security_invoker = true) AS
SELECT
  p.id,
  p.full_name_ar,
  p.full_name_en,
  p.initials,
  p.avatar_url,
  p.bio_ar,
  p.bio_en,
  p.account_status,
  ip.slug,
  ip.title_ar,
  ip.title_en,
  ip.short_bio_ar,
  ip.short_bio_en,
  ip.biography_ar,
  ip.biography_en,
  ip.expertise,
  ip.experience,
  ip.social_links,
  ip.accent,
  ip.featured,
  ip.created_at
FROM public.profiles p
JOIN public.instructor_profiles ip ON ip.user_id = p.id
WHERE p.account_status = 'active';

GRANT SELECT ON public.public_instructor_directory TO anon, authenticated;

-- Tighten profiles_instructor_enrolled_students (0014) to active/pending statuses only
DROP POLICY IF EXISTS profiles_instructor_enrolled_students ON public.profiles;
CREATE POLICY profiles_instructor_enrolled_students
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.enrollment_requests er
      WHERE er.student_id = profiles.id
        AND er.status IN ('pending', 'awaiting_payment', 'payment_confirmed', 'active')
        AND private.is_assigned_instructor(er.course_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.course_enrollments ce
      WHERE ce.student_id = profiles.id
        AND ce.is_suspended = false
        AND private.is_assigned_instructor(ce.course_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 4. HIGH-2: Prevent student privilege escalation on public.course_community_posts
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS community_posts_insert_member ON public.course_community_posts;
CREATE POLICY community_posts_insert_member
  ON public.course_community_posts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND (
      private.is_active_student_in_course(course_id)
      OR private.is_assigned_instructor(course_id)
      OR private.is_super_admin()
    )
    AND EXISTS (
      SELECT 1 FROM public.course_communities cc
      WHERE cc.course_id = course_community_posts.course_id
        AND cc.is_active = true
    )
    AND (
      private.is_assigned_instructor(course_id)
      OR private.is_super_admin()
      OR (
        is_pinned = false
        AND is_announcement = false
        AND is_hidden = false
        AND is_reported = false
        AND likes_count = 0
      )
    )
  );

CREATE OR REPLACE FUNCTION private.guard_community_post_moderation_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL
     AND NOT (private.is_assigned_instructor(OLD.course_id) OR private.is_super_admin()) THEN
    IF NEW.is_pinned IS DISTINCT FROM OLD.is_pinned
       OR NEW.is_announcement IS DISTINCT FROM OLD.is_announcement
       OR NEW.is_hidden IS DISTINCT FROM OLD.is_hidden
       OR NEW.is_reported IS DISTINCT FROM OLD.is_reported
       OR NEW.likes_count IS DISTINCT FROM OLD.likes_count
       OR NEW.course_id IS DISTINCT FROM OLD.course_id
       OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN
      RAISE EXCEPTION 'Forbidden: only course staff can modify post moderation or ownership fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_community_post_moderation_fields ON public.course_community_posts;
CREATE TRIGGER trg_guard_community_post_moderation_fields
  BEFORE UPDATE ON public.course_community_posts
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_community_post_moderation_fields();

-- -----------------------------------------------------------------------------
-- 5. HIGH-3: Tighten direct INSERT policies on course_reviews & enrollment_disputes
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "course_reviews_student_insert" ON public.course_reviews;
CREATE POLICY "course_reviews_student_insert"
  ON public.course_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    student_id = (SELECT auth.uid())
    AND private.is_active_student_in_course(course_id)
    AND status = 'pending'
    AND moderation_note IS NULL
  );

DROP POLICY IF EXISTS "enrollment_disputes_student_insert" ON public.enrollment_disputes;
CREATE POLICY "enrollment_disputes_student_insert"
  ON public.enrollment_disputes FOR INSERT
  TO authenticated
  WITH CHECK (
    student_id = (SELECT auth.uid())
    AND status = 'open'
    AND refund_confirmed_by_parties = false
    AND resolved_by IS NULL
    AND resolved_at IS NULL
    AND resolution_note IS NULL
    AND EXISTS (
      SELECT 1 FROM public.enrollment_requests er
      WHERE er.id = enrollment_disputes.enrollment_request_id
        AND er.student_id = (SELECT auth.uid())
        AND er.course_id = enrollment_disputes.course_id
    )
  );

-- -----------------------------------------------------------------------------
-- 6. HIGH-5: Safe UUID parsing helper & updated Storage RLS policies
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.try_uuid(p_val text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN p_val::uuid
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.try_uuid(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.try_uuid(text) TO authenticated;

DROP POLICY IF EXISTS "course_resources_storage_select" ON storage.objects;
CREATE POLICY "course_resources_storage_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'course-resources'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
      OR private.is_active_student_in_course(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "course_resources_storage_insert" ON storage.objects;
CREATE POLICY "course_resources_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'course-resources'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "course_resources_storage_update" ON storage.objects;
CREATE POLICY "course_resources_storage_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'course-resources'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "course_resources_storage_delete" ON storage.objects;
CREATE POLICY "course_resources_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'course-resources'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "community_attachments_storage_select" ON storage.objects;
CREATE POLICY "community_attachments_storage_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'community-attachments'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
      OR private.is_active_student_in_course(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "community_attachments_storage_insert" ON storage.objects;
CREATE POLICY "community_attachments_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'community-attachments'
    AND (
      private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
      OR private.is_active_student_in_course(private.try_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "community_attachments_storage_delete" ON storage.objects;
CREATE POLICY "community_attachments_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'community-attachments'
    AND (
      owner = (SELECT auth.uid())
      OR private.is_super_admin()
      OR private.is_assigned_instructor(private.try_uuid((storage.foldername(name))[1]))
    )
  );

-- -----------------------------------------------------------------------------
-- 7. HIGH-6: Fix CHECK constraint violation in rpc_cancel_enrollment_request
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_cancel_enrollment_request(
  p_request_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_req record;
  v_actor_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_req FROM public.enrollment_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.status NOT IN ('pending', 'awaiting_payment') THEN
    RAISE EXCEPTION 'Enrollment request cannot be cancelled in its current state';
  END IF;

  IF private.is_super_admin() THEN
    v_actor_role := 'admin';
  ELSIF private.is_assigned_instructor(v_req.course_id) THEN
    v_actor_role := 'instructor';
  ELSIF v_req.student_id = v_uid THEN
    v_actor_role := 'student';
  ELSE
    RAISE EXCEPTION 'Unauthorized to cancel this enrollment request';
  END IF;

  UPDATE public.enrollment_requests
  SET status = 'cancelled',
      review_note = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), review_note),
      updated_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.enrollment_audit_events (
    enrollment_request_id, event_type, actor_id, actor_role, previous_status, new_status, reason
  )
  VALUES (
    p_request_id,
    CASE WHEN v_actor_role = 'student' THEN 'enrollment_cancelled' ELSE 'admin_override' END,
    v_uid,
    v_actor_role,
    v_req.status,
    'cancelled',
    NULLIF(trim(COALESCE(p_reason, '')), '')
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. MEDIUM: Drop dangling rpc_bootstrap_super_admin()
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.rpc_bootstrap_super_admin();

-- -----------------------------------------------------------------------------
-- 9. MEDIUM + RATE LIMITING: Enforce account_status = 'active', capacity/window
--    checks, and DB-level rate limits across RPCs and helpers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.is_conversation_participant(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    JOIN public.profiles p ON p.id = cp.user_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = (SELECT auth.uid())
      AND p.account_status = 'active'
  );
$$;

-- rpc_submit_enrollment_request: active account + capacity + date window + rate limit (5 / 10 min)
CREATE OR REPLACE FUNCTION public.rpc_submit_enrollment_request(
  p_course_id uuid,
  p_student_message text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_course record;
  v_pricing record;
  v_lead_id uuid;
  v_req_id uuid;
  v_recent_count integer := 0;
  v_enrolled_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Your account is not active.';
  END IF;

  -- DB-level rate limit: max 5 enrollment requests per 10 minutes
  SELECT count(*)::integer INTO v_recent_count
  FROM public.enrollment_requests
  WHERE student_id = v_uid
    AND created_at > now() - interval '10 minutes';

  IF v_recent_count >= 5 THEN
    RAISE EXCEPTION 'Too many enrollment requests. Please wait a few minutes before trying again.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE id = p_course_id AND status = 'published' AND is_suspended = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course is not available for enrollment';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.course_enrollments
    WHERE student_id = v_uid AND course_id = p_course_id AND is_suspended = false
  ) THEN
    RAISE EXCEPTION 'Already enrolled in this course';
  END IF;

  SELECT * INTO v_pricing FROM public.course_payment_settings WHERE course_id = p_course_id;
  IF FOUND THEN
    IF v_pricing.enrollment_open = false THEN
      RAISE EXCEPTION 'Enrollment is currently closed for this course';
    END IF;
    IF v_pricing.enrollment_start_date IS NOT NULL AND CURRENT_DATE < v_pricing.enrollment_start_date THEN
      RAISE EXCEPTION 'Enrollment has not opened yet for this course';
    END IF;
    IF v_pricing.enrollment_end_date IS NOT NULL AND CURRENT_DATE > v_pricing.enrollment_end_date THEN
      RAISE EXCEPTION 'Enrollment period has ended for this course';
    END IF;
    IF v_pricing.max_capacity IS NOT NULL THEN
      SELECT count(*)::integer INTO v_enrolled_count
      FROM public.course_enrollments
      WHERE course_id = p_course_id AND is_suspended = false;
      IF v_enrolled_count >= v_pricing.max_capacity THEN
        RAISE EXCEPTION 'This course has reached its maximum enrollment capacity';
      END IF;
    END IF;
  END IF;

  SELECT instructor_id INTO v_lead_id
  FROM public.course_instructors
  WHERE course_id = p_course_id AND role = 'lead'
  LIMIT 1;

  INSERT INTO public.enrollment_requests (
    student_id, course_id, lead_instructor_id, status, payment_status,
    price_snapshot, currency, is_free_snapshot, student_message
  )
  VALUES (
    v_uid,
    p_course_id,
    v_lead_id,
    'pending',
    CASE WHEN COALESCE(v_pricing.is_free, false) THEN 'not_required' ELSE 'unpaid' END,
    CASE WHEN COALESCE(v_pricing.is_free, false) THEN 0 ELSE COALESCE(v_pricing.price_amount, 1500) END,
    COALESCE(v_pricing.currency, 'EGP'),
    COALESCE(v_pricing.is_free, false),
    NULLIF(trim(COALESCE(p_student_message, '')), '')
  )
  RETURNING id INTO v_req_id;

  INSERT INTO public.enrollment_audit_events (enrollment_request_id, event_type, actor_id, actor_role, new_status, reason)
  VALUES (
    v_req_id,
    'request_created',
    v_uid,
    'student',
    'pending',
    format('Price snapshot: %s %s', COALESCE(v_pricing.price_amount, 1500), COALESCE(v_pricing.currency, 'EGP'))
  );

  INSERT INTO public.notifications (user_id, kind, title_ar, title_en, body_ar, body_en, target_path)
  VALUES (
    v_uid, 'update',
    'تم إرسال طلب الالتحاق', 'Enrollment Request Submitted',
    format('تم إرسال طلبك لدورة "%s" وهو بانتظار رد المدرب.', v_course.title_ar),
    format('Your request for "%s" was submitted and is awaiting instructor review.', v_course.title_en),
    '/student/enrollment-requests'
  );

  IF v_lead_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, kind, title_ar, title_en, body_ar, body_en, target_path)
    VALUES (
      v_lead_id, 'update',
      'طلب التحاق جديد', 'New Enrollment Request',
      format('ورد طلب التحاق جديد لدورة "%s".', v_course.title_ar),
      format('A new enrollment request arrived for "%s".', v_course.title_en),
      '/instructor/enrollments'
    );
  END IF;

  RETURN v_req_id;
END;
$$;

-- rpc_submit_instructor_application: active account + rate limit (3 / hour)
CREATE OR REPLACE FUNCTION public.rpc_submit_instructor_application(
  p_full_name_ar TEXT,
  p_full_name_en TEXT,
  p_title_ar TEXT,
  p_title_en TEXT,
  p_bio_ar TEXT DEFAULT '',
  p_bio_en TEXT DEFAULT '',
  p_avatar_url TEXT DEFAULT NULL,
  p_expertise JSONB DEFAULT '[]'::jsonb,
  p_linkedin_url TEXT DEFAULT NULL,
  p_website_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_app_id UUID;
  v_clean_ar TEXT := BTRIM(COALESCE(p_full_name_ar, ''));
  v_clean_en TEXT := BTRIM(COALESCE(p_full_name_en, ''));
  v_initials TEXT;
  v_recent_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Your account is not active.';
  END IF;

  -- DB-level rate limit: max 3 applications per hour
  SELECT count(*)::integer INTO v_recent_count
  FROM public.instructor_applications
  WHERE user_id = v_uid
    AND created_at > now() - interval '1 hour';

  IF v_recent_count >= 3 THEN
    RAISE EXCEPTION 'Too many instructor applications submitted recently. Please try again later.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_clean_ar = '' OR v_clean_en = '' THEN
    RAISE EXCEPTION 'Arabic and English full names are required.';
  END IF;

  IF BTRIM(COALESCE(p_title_ar, '')) = '' OR BTRIM(COALESCE(p_title_en, '')) = '' THEN
    RAISE EXCEPTION 'Arabic and English professional titles are required.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = v_uid AND role = 'instructor'
  ) THEN
    RAISE EXCEPTION 'Your account already has Instructor access.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.instructor_applications
    WHERE user_id = v_uid AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending instructor application under review.';
  END IF;

  v_initials := upper(substr(regexp_replace(v_clean_en, '\s+', '', 'g'), 1, 2));
  IF v_initials = '' THEN v_initials := 'IN'; END IF;

  UPDATE public.profiles
  SET
    full_name_ar = v_clean_ar,
    full_name_en = v_clean_en,
    initials = v_initials,
    avatar_url = COALESCE(NULLIF(BTRIM(COALESCE(p_avatar_url, '')), ''), avatar_url),
    updated_at = now()
  WHERE id = v_uid;

  INSERT INTO public.instructor_applications (
    user_id, full_name_ar, full_name_en, title_ar, title_en,
    bio_ar, bio_en, avatar_url, expertise, linkedin_url, website_url, status
  )
  VALUES (
    v_uid, v_clean_ar, v_clean_en, BTRIM(p_title_ar), BTRIM(p_title_en),
    BTRIM(COALESCE(p_bio_ar, '')), BTRIM(COALESCE(p_bio_en, '')),
    NULLIF(BTRIM(COALESCE(p_avatar_url, '')), ''),
    COALESCE(p_expertise, '[]'::jsonb),
    NULLIF(BTRIM(COALESCE(p_linkedin_url, '')), ''),
    NULLIF(BTRIM(COALESCE(p_website_url, '')), ''),
    'pending'
  )
  RETURNING id INTO v_app_id;

  PERFORM private.notify_super_admins(
    'system',
    'طلب انضمام محاضر جديد',
    'New Instructor Application',
    format('تقدّم %s بطلب للانضمام كمحاضر (%s).', v_clean_ar, BTRIM(p_title_ar)),
    format('%s applied to join as an instructor (%s).', v_clean_en, BTRIM(p_title_en)),
    '/admin/instructors'
  );

  RETURN jsonb_build_object(
    'application_id', v_app_id,
    'status', 'pending'
  );
END;
$$;

-- rpc_student_request_certificate: add DB-level rate limit (max 5 / 10 min)
CREATE OR REPLACE FUNCTION public.rpc_student_request_certificate(
  p_course_id UUID,
  p_preferred_name_ar TEXT DEFAULT NULL,
  p_preferred_name_en TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_course public.courses%ROWTYPE;
  v_student public.profiles%ROWTYPE;
  v_existing public.certificates%ROWTYPE;
  v_has_existing BOOLEAN := false;
  v_completed_count INTEGER := 0;
  v_total_count INTEGER := 0;
  v_percent INTEGER := 0;
  v_total_seconds NUMERIC := 0;
  v_course_hours NUMERIC(6,1) := 1.0;
  v_completion_date DATE := CURRENT_DATE;
  v_inst_name_ar TEXT := 'فريق أكاديمية أثر';
  v_inst_name_en TEXT := 'ATHAR ACADEMY Faculty';
  v_inst_title_ar TEXT := 'محاضر الدورة';
  v_inst_title_en TEXT := 'Course Instructor';
  v_student_name_ar TEXT;
  v_student_name_en TEXT;
  v_cert_code TEXT;
  v_cert_id UUID;
  v_inst_id UUID;
  v_recent_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT private.is_active_student_in_course(p_course_id) THEN
    RAISE EXCEPTION 'يجب أن تكون مشتركًا بشكل نشط في هذه الدورة لطلب الشهادة.';
  END IF;

  -- DB-level rate limit: max 5 certificate requests per 10 minutes
  SELECT count(*)::integer INTO v_recent_count
  FROM public.certificates
  WHERE student_id = v_uid
    AND requested_at > now() - interval '10 minutes';

  IF v_recent_count >= 5 THEN
    RAISE EXCEPTION 'Too many certificate requests. Please wait a few minutes before trying again.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  SELECT cp.completed_count, cp.total_count, cp.percent
  INTO v_completed_count, v_total_count, v_percent
  FROM public.rpc_calculate_course_progress(p_course_id) AS cp;

  IF COALESCE(v_total_count, 0) = 0 OR COALESCE(v_percent, 0) < 100 OR COALESCE(v_completed_count, 0) < COALESCE(v_total_count, 0) THEN
    RAISE EXCEPTION 'يجب إتمام 100%% من دروس الدورة أولًا قبل طلب الشهادة (التقدم الحالي: %s%%).',
      COALESCE(v_percent, 0)
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_existing
  FROM public.certificates
  WHERE student_id = v_uid AND course_id = p_course_id;
  v_has_existing := FOUND;

  IF v_has_existing AND v_existing.status = 'approved' THEN
    RETURN jsonb_build_object(
      'certificate_id', v_existing.id,
      'certificate_code', v_existing.certificate_code,
      'status', v_existing.status,
      'already_approved', true
    );
  END IF;

  IF v_has_existing AND v_existing.status = 'pending_approval' THEN
    RETURN jsonb_build_object(
      'certificate_id', v_existing.id,
      'certificate_code', v_existing.certificate_code,
      'status', v_existing.status,
      'already_pending', true
    );
  END IF;

  SELECT * INTO v_student FROM public.profiles WHERE id = v_uid;

  v_student_name_ar := COALESCE(
    NULLIF(BTRIM(COALESCE(p_preferred_name_ar, '')), ''),
    NULLIF(BTRIM(COALESCE(v_student.full_name_ar, '')), ''),
    NULLIF(BTRIM(COALESCE(v_student.full_name_en, '')), ''),
    v_student.email,
    'طالب أكاديمية أثر'
  );
  v_student_name_en := COALESCE(
    NULLIF(BTRIM(COALESCE(p_preferred_name_en, '')), ''),
    NULLIF(BTRIM(COALESCE(v_student.full_name_en, '')), ''),
    v_student_name_ar
  );

  SELECT COALESCE(SUM(
    CASE
      WHEN COALESCE(l.duration_seconds, 0) > 0 THEN l.duration_seconds
      WHEN COALESCE(l.duration_minutes, 0) > 0 THEN l.duration_minutes * 60
      ELSE 0
    END
  ), 0)
  INTO v_total_seconds
  FROM public.lessons l
  WHERE l.course_id = p_course_id
    AND l.status = 'published'
    AND COALESCE(l.is_hidden_by_admin, false) = false;

  v_course_hours := GREATEST(0.5, ROUND((v_total_seconds / 3600.0)::numeric, 1));

  SELECT COALESCE(MAX(lp.completed_at)::date, CURRENT_DATE)
  INTO v_completion_date
  FROM public.lesson_progress lp
  WHERE lp.student_id = v_uid
    AND lp.course_id = p_course_id
    AND lp.is_completed = true;

  SELECT
    COALESCE(NULLIF(BTRIM(pr.full_name_ar), ''), NULLIF(BTRIM(pr.full_name_en), ''), v_inst_name_ar),
    COALESCE(NULLIF(BTRIM(pr.full_name_en), ''), NULLIF(BTRIM(pr.full_name_ar), ''), v_inst_name_en),
    COALESCE(NULLIF(BTRIM(ip.title_ar), ''), v_inst_title_ar),
    COALESCE(NULLIF(BTRIM(ip.title_en), ''), v_inst_title_en)
  INTO v_inst_name_ar, v_inst_name_en, v_inst_title_ar, v_inst_title_en
  FROM public.course_instructors ci
  JOIN public.profiles pr ON pr.id = ci.instructor_id
  LEFT JOIN public.instructor_profiles ip ON ip.user_id = ci.instructor_id
  WHERE ci.course_id = p_course_id
  ORDER BY (CASE WHEN ci.role = 'lead' THEN 0 ELSE 1 END), ci.created_at ASC
  LIMIT 1;

  v_cert_code := CASE
    WHEN v_has_existing AND NULLIF(BTRIM(v_existing.certificate_code), '') IS NOT NULL
      THEN v_existing.certificate_code
    ELSE 'ATHAR-' || to_char(now(), 'YYYY') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  END;

  INSERT INTO public.certificates (
    student_id, course_id, certificate_code, status,
    student_name_ar, student_name_en, course_title_ar, course_title_en,
    course_hours, completion_date,
    instructor_name_ar, instructor_name_en, instructor_title_ar, instructor_title_en,
    rejection_reason, requested_at, updated_at
  )
  VALUES (
    v_uid, p_course_id, v_cert_code, 'pending_approval',
    v_student_name_ar, v_student_name_en, v_course.title_ar, v_course.title_en,
    v_course_hours, v_completion_date,
    v_inst_name_ar, v_inst_name_en, v_inst_title_ar, v_inst_title_en,
    NULL, now(), now()
  )
  ON CONFLICT (student_id, course_id) DO UPDATE SET
    status = 'pending_approval',
    student_name_ar = EXCLUDED.student_name_ar,
    student_name_en = EXCLUDED.student_name_en,
    course_title_ar = EXCLUDED.course_title_ar,
    course_title_en = EXCLUDED.course_title_en,
    course_hours = EXCLUDED.course_hours,
    completion_date = EXCLUDED.completion_date,
    instructor_name_ar = EXCLUDED.instructor_name_ar,
    instructor_name_en = EXCLUDED.instructor_name_en,
    instructor_title_ar = EXCLUDED.instructor_title_ar,
    instructor_title_en = EXCLUDED.instructor_title_en,
    rejection_reason = NULL,
    requested_at = now(),
    updated_at = now()
  RETURNING id INTO v_cert_id;

  FOR v_inst_id IN
    SELECT DISTINCT ci.instructor_id
    FROM public.course_instructors ci
    WHERE ci.course_id = p_course_id
  LOOP
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_inst_id, 'update',
      'طلب اعتماد شهادة جديد', 'New Certificate Approval Request',
      format('أتمّ الطالب %s دورة "%s" بنسبة 100%% وطلب اعتماد شهادته.', v_student_name_ar, v_course.title_ar),
      format('Student %s completed 100%% of "%s" and requested certificate approval.', v_student_name_en, v_course.title_en),
      '/instructor/certificates'
    );
  END LOOP;

  RETURN jsonb_build_object(
    'certificate_id', v_cert_id,
    'certificate_code', v_cert_code,
    'status', 'pending_approval',
    'course_hours', v_course_hours,
    'completion_date', v_completion_date
  );
END;
$$;

-- rpc_get_my_community_hub: enforce account_status = 'active'
CREATE OR REPLACE FUNCTION public.rpc_get_my_community_hub()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_is_admin BOOLEAN;
  v_communities JSONB := '[]'::jsonb;
  v_posts JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RETURN jsonb_build_object('communities', '[]'::jsonb, 'posts', '[]'::jsonb);
  END IF;

  v_is_admin := private.is_super_admin();

  WITH allowed_courses AS (
    SELECT c.id, c.slug, true AS is_staff
    FROM public.courses c
    WHERE v_is_admin
       OR EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = c.id AND ci.instructor_id = v_uid)
    UNION
    SELECT c.id, c.slug, false AS is_staff
    FROM public.courses c
    JOIN public.course_enrollments ce ON ce.course_id = c.id
    WHERE ce.student_id = v_uid AND ce.is_suspended = false
  ),
  dedup_courses AS (
    SELECT id, slug, bool_or(is_staff) AS is_staff
    FROM allowed_courses
    GROUP BY id, slug
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'course_id', cc.course_id,
      'course_slug', dc.slug,
      'title_ar', cc.title_ar,
      'title_en', cc.title_en,
      'description_ar', cc.description_ar,
      'description_en', cc.description_en,
      'created_by', cc.created_by,
      'is_active', cc.is_active,
      'created_at', cc.created_at
    ) ORDER BY cc.created_at DESC
  ), '[]'::jsonb)
  INTO v_communities
  FROM public.course_communities cc
  JOIN dedup_courses dc ON dc.id = cc.course_id
  WHERE cc.is_active = true OR dc.is_staff;

  WITH allowed_courses AS (
    SELECT c.id, c.slug, true AS is_staff
    FROM public.courses c
    WHERE v_is_admin
       OR EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = c.id AND ci.instructor_id = v_uid)
    UNION
    SELECT c.id, c.slug, false AS is_staff
    FROM public.courses c
    JOIN public.course_enrollments ce ON ce.course_id = c.id
    WHERE ce.student_id = v_uid AND ce.is_suspended = false
  ),
  dedup_courses AS (
    SELECT id, slug, bool_or(is_staff) AS is_staff
    FROM allowed_courses
    GROUP BY id, slug
  ),
  visible_posts AS (
    SELECT
      p.id, p.course_id, dc.slug AS course_slug, dc.is_staff, p.author_id,
      COALESCE(pr.full_name_ar, pr.full_name_en, 'عضو') AS author_name_ar,
      COALESCE(pr.full_name_en, pr.full_name_ar, 'Member') AS author_name_en,
      COALESCE(pr.initials, 'AT') AS author_initials,
      CASE
        WHEN EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = p.course_id AND ci.instructor_id = p.author_id)
          THEN 'instructor'
        ELSE 'student'
      END AS author_role,
      p.title, p.content, p.is_pinned, p.is_announcement, p.is_hidden, p.is_reported, p.likes_count, p.created_at
    FROM public.course_community_posts p
    JOIN dedup_courses dc ON dc.id = p.course_id
    JOIN public.course_communities cc ON cc.course_id = p.course_id AND cc.is_active = true
    LEFT JOIN public.profiles pr ON pr.id = p.author_id
    WHERE dc.is_staff OR p.is_hidden = false
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', vp.id,
      'course_id', vp.course_id,
      'course_slug', vp.course_slug,
      'author_id', vp.author_id,
      'author_name_ar', vp.author_name_ar,
      'author_name_en', vp.author_name_en,
      'author_initials', vp.author_initials,
      'author_role', vp.author_role,
      'title', vp.title,
      'content', vp.content,
      'is_pinned', vp.is_pinned,
      'is_announcement', vp.is_announcement,
      'is_hidden', vp.is_hidden,
      'is_reported', vp.is_reported,
      'likes_count', vp.likes_count,
      'created_at', vp.created_at,
      'replies', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', cm.id,
            'author_id', cm.author_id,
            'author_name_ar', COALESCE(cpr.full_name_ar, cpr.full_name_en, 'عضو'),
            'author_name_en', COALESCE(cpr.full_name_en, cpr.full_name_ar, 'Member'),
            'author_initials', COALESCE(cpr.initials, 'AT'),
            'author_role', CASE
              WHEN EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = vp.course_id AND ci.instructor_id = cm.author_id)
                THEN 'instructor'
              ELSE 'student'
            END,
            'content', cm.content,
            'created_at', cm.created_at
          ) ORDER BY cm.created_at ASC
        )
        FROM public.community_comments cm
        LEFT JOIN public.profiles cpr ON cpr.id = cm.author_id
        WHERE cm.post_id = vp.id
          AND (vp.is_staff OR cm.is_hidden = false)
      ), '[]'::jsonb)
    ) ORDER BY vp.is_pinned DESC, vp.created_at DESC
  ), '[]'::jsonb)
  INTO v_posts
  FROM visible_posts vp;

  RETURN jsonb_build_object(
    'communities', v_communities,
    'posts', v_posts
  );
END;
$$;

-- rpc_get_my_messaging_hub: enforce account_status = 'active'
CREATE OR REPLACE FUNCTION public.rpc_get_my_messaging_hub()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_conversations JSONB := '[]'::jsonb;
  v_contacts JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RETURN jsonb_build_object('conversations', '[]'::jsonb, 'contacts', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(conv_obj ORDER BY updated_at DESC), '[]'::jsonb)
  INTO v_conversations
  FROM (
    SELECT
      c.updated_at,
      jsonb_build_object(
        'id', c.id,
        'course_id', c.course_id,
        'course_slug', cr.slug,
        'course_title_ar', cr.title_ar,
        'course_title_en', cr.title_en,
        'unread_count', me.unread_count,
        'updated_at', c.updated_at,
        'other_user_id', other_p.user_id,
        'other_name_ar', COALESCE(opr.full_name_ar, opr.full_name_en, 'مستخدم'),
        'other_name_en', COALESCE(opr.full_name_en, opr.full_name_ar, 'User'),
        'other_initials', COALESCE(opr.initials, 'AT'),
        'other_instructor_slug', oip.slug,
        'other_role', CASE
          WHEN EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = c.course_id AND ci.instructor_id = other_p.user_id)
            THEN 'instructor'
          ELSE 'student'
        END,
        'messages', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'sender_id', m.sender_id,
              'sender_role', CASE
                WHEN EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = c.course_id AND ci.instructor_id = m.sender_id)
                  THEN 'instructor'
                ELSE 'student'
              END,
              'content', m.content,
              'created_at', m.created_at
            ) ORDER BY m.created_at ASC
          )
          FROM public.messages m
          WHERE m.conversation_id = c.id
        ), '[]'::jsonb)
      ) AS conv_obj
    FROM public.conversations c
    JOIN public.conversation_participants me
      ON me.conversation_id = c.id AND me.user_id = v_uid
    JOIN public.conversation_participants other_p
      ON other_p.conversation_id = c.id AND other_p.user_id <> v_uid
    JOIN public.courses cr ON cr.id = c.course_id
    LEFT JOIN public.profiles opr ON opr.id = other_p.user_id
    LEFT JOIN public.instructor_profiles oip ON oip.user_id = other_p.user_id
  ) sub;

  SELECT COALESCE(jsonb_agg(contact_obj), '[]'::jsonb)
  INTO v_contacts
  FROM (
    SELECT DISTINCT ON (course_id, user_id)
      jsonb_build_object(
        'course_id', course_id,
        'course_slug', course_slug,
        'course_title_ar', course_title_ar,
        'course_title_en', course_title_en,
        'user_id', user_id,
        'name_ar', name_ar,
        'name_en', name_en,
        'initials', initials,
        'role', role,
        'instructor_slug', instructor_slug
      ) AS contact_obj
    FROM (
      SELECT
        cr.id AS course_id, cr.slug AS course_slug,
        cr.title_ar AS course_title_ar, cr.title_en AS course_title_en,
        ci.instructor_id AS user_id,
        COALESCE(pr.full_name_ar, pr.full_name_en, 'مدرب') AS name_ar,
        COALESCE(pr.full_name_en, pr.full_name_ar, 'Instructor') AS name_en,
        COALESCE(pr.initials, 'IN') AS initials,
        'instructor'::text AS role,
        ip.slug AS instructor_slug
      FROM public.course_enrollments ce
      JOIN public.courses cr ON cr.id = ce.course_id
      JOIN public.course_instructors ci ON ci.course_id = ce.course_id
      LEFT JOIN public.profiles pr ON pr.id = ci.instructor_id
      LEFT JOIN public.instructor_profiles ip ON ip.user_id = ci.instructor_id
      WHERE ce.student_id = v_uid
        AND ce.is_suspended = false
        AND ci.instructor_id <> v_uid

      UNION ALL

      SELECT
        cr.id AS course_id, cr.slug AS course_slug,
        cr.title_ar AS course_title_ar, cr.title_en AS course_title_en,
        ce.student_id AS user_id,
        COALESCE(pr.full_name_ar, pr.full_name_en, 'طالب') AS name_ar,
        COALESCE(pr.full_name_en, pr.full_name_ar, 'Student') AS name_en,
        COALESCE(pr.initials, 'ST') AS initials,
        'student'::text AS role,
        NULL::text AS instructor_slug
      FROM public.course_instructors ci
      JOIN public.courses cr ON cr.id = ci.course_id
      JOIN public.course_enrollments ce ON ce.course_id = ci.course_id AND ce.is_suspended = false
      LEFT JOIN public.profiles pr ON pr.id = ce.student_id
      WHERE ci.instructor_id = v_uid
        AND ce.student_id <> v_uid
    ) raw_contacts
  ) dedup_contacts;

  RETURN jsonb_build_object(
    'conversations', v_conversations,
    'contacts', v_contacts
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. MEDIUM: Verify instructor/super_admin role in rpc_admin_set_course_instructor
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_admin_set_course_instructor(
  p_course_id uuid,
  p_instructor_id uuid,
  p_action text,
  p_can_confirm_payments boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin authorization required';
  END IF;

  IF p_action <> 'remove' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = p_instructor_id
        AND role IN ('instructor', 'super_admin')
    ) THEN
      RAISE EXCEPTION 'Target user does not hold an instructor or super_admin role.';
    END IF;
  END IF;

  IF p_action = 'remove' THEN
    DELETE FROM public.course_instructors
    WHERE course_id = p_course_id AND instructor_id = p_instructor_id;
  ELSIF p_action = 'set_lead' THEN
    UPDATE public.course_instructors
    SET role = 'co_instructor'
    WHERE course_id = p_course_id AND role = 'lead' AND instructor_id <> p_instructor_id;

    INSERT INTO public.course_instructors (course_id, instructor_id, role, can_confirm_payments, assigned_by)
    VALUES (p_course_id, p_instructor_id, 'lead', true, v_uid)
    ON CONFLICT (course_id, instructor_id) DO UPDATE
      SET role = 'lead', can_confirm_payments = true;
  ELSIF p_action = 'set_co' THEN
    INSERT INTO public.course_instructors (course_id, instructor_id, role, can_confirm_payments, assigned_by)
    VALUES (p_course_id, p_instructor_id, 'co_instructor', COALESCE(p_can_confirm_payments, false), v_uid)
    ON CONFLICT (course_id, instructor_id) DO UPDATE
      SET role = 'co_instructor', can_confirm_payments = COALESCE(p_can_confirm_payments, false);
  ELSIF p_action = 'set_payment_permission' THEN
    UPDATE public.course_instructors
    SET can_confirm_payments = COALESCE(p_can_confirm_payments, false)
    WHERE course_id = p_course_id AND instructor_id = p_instructor_id;
  ELSIF p_action = 'assign' THEN
    IF NOT EXISTS (SELECT 1 FROM public.course_instructors WHERE course_id = p_course_id AND role = 'lead') THEN
      INSERT INTO public.course_instructors (course_id, instructor_id, role, can_confirm_payments, assigned_by)
      VALUES (p_course_id, p_instructor_id, 'lead', true, v_uid)
      ON CONFLICT (course_id, instructor_id) DO NOTHING;
    ELSE
      INSERT INTO public.course_instructors (course_id, instructor_id, role, can_confirm_payments, assigned_by)
      VALUES (p_course_id, p_instructor_id, 'co_instructor', COALESCE(p_can_confirm_payments, false), v_uid)
      ON CONFLICT (course_id, instructor_id) DO NOTHING;
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid action: %', p_action;
  END IF;

  INSERT INTO public.admin_audit_events (actor_id, target_user_id, course_id, action_type, metadata)
  VALUES (
    v_uid, p_instructor_id, p_course_id,
    'course_instructor_' || p_action,
    jsonb_build_object('can_confirm_payments', p_can_confirm_payments)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. MEDIUM: BEFORE DELETE & BEFORE INSERT moderation/status guard triggers
--     on public.lessons and public.lesson_resources
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_lesson_delete_and_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course_status TEXT;
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_super_admin() THEN
    IF TG_OP = 'DELETE' THEN
      IF COALESCE(OLD.is_hidden_by_admin, false) = true
         OR COALESCE(OLD.is_video_hidden_by_admin, false) = true
         OR COALESCE(OLD.admin_moderation_status, 'none') IN ('hidden', 'video_hidden', 'correction_requested', 'correction_submitted') THEN
        RAISE EXCEPTION 'Forbidden: only Super Admin can delete an admin-moderated lesson.';
      END IF;
      RETURN OLD;
    ELSIF TG_OP = 'INSERT' THEN
      IF NEW.status = 'published' THEN
        SELECT status INTO v_course_status FROM public.courses WHERE id = NEW.course_id;
        IF COALESCE(v_course_status, 'draft') <> 'published' THEN
          RAISE EXCEPTION 'Forbidden: cannot insert a published lesson into an unpublished course.';
        END IF;
      END IF;
      IF COALESCE(NEW.is_hidden_by_admin, false) = true
         OR COALESCE(NEW.is_video_hidden_by_admin, false) = true
         OR COALESCE(NEW.admin_moderation_status, 'none') <> 'none' THEN
        RAISE EXCEPTION 'Forbidden: only Super Admin can set admin moderation flags.';
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_lesson_delete_and_insert ON public.lessons;
CREATE TRIGGER trg_guard_lesson_delete_and_insert
  BEFORE INSERT OR DELETE ON public.lessons
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_lesson_delete_and_insert();

CREATE OR REPLACE FUNCTION private.guard_resource_delete_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_super_admin() THEN
    IF COALESCE(OLD.is_hidden_by_admin, false) = true THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can delete an admin-moderated resource.';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_resource_delete_moderation ON public.lesson_resources;
CREATE TRIGGER trg_guard_resource_delete_moderation
  BEFORE DELETE ON public.lesson_resources
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_resource_delete_moderation();

-- -----------------------------------------------------------------------------
-- 12. MEDIUM: Explicit TO authenticated on policies from 0026 & 0027
--     (community_posts_insert_member was already recreated above with TO authenticated)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS course_communities_select ON public.course_communities;
CREATE POLICY course_communities_select ON public.course_communities
  FOR SELECT
  TO authenticated
  USING (
    private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
    OR (is_active = true AND private.is_active_student_in_course(course_id))
  );

DROP POLICY IF EXISTS course_communities_instructor_manage ON public.course_communities;
CREATE POLICY course_communities_instructor_manage ON public.course_communities
  FOR ALL
  TO authenticated
  USING (private.is_assigned_instructor(course_id) OR private.is_super_admin())
  WITH CHECK (private.is_assigned_instructor(course_id) OR private.is_super_admin());

DROP POLICY IF EXISTS community_comments_insert ON public.community_comments;
CREATE POLICY community_comments_insert ON public.community_comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND (
      private.is_active_student_in_course(course_id)
      OR private.is_assigned_instructor(course_id)
      OR private.is_super_admin()
    )
    AND EXISTS (
      SELECT 1 FROM public.course_communities cc
      WHERE cc.course_id = community_comments.course_id
        AND cc.is_active = true
    )
  );

DROP POLICY IF EXISTS certificates_instructor_manage ON public.certificates;
CREATE POLICY certificates_instructor_manage ON public.certificates
  FOR ALL
  TO authenticated
  USING (private.is_assigned_instructor(course_id))
  WITH CHECK (private.is_assigned_instructor(course_id));

-- -----------------------------------------------------------------------------
-- 13. HIGH-4: Revoke PUBLIC & anon EXECUTE on 0024-0027 RPCs and lock down
--     internal private.* helpers & trigger functions
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_approve_lesson_revision(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_approve_lesson_revision(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_calculate_course_progress(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_calculate_course_progress(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_upsert_lesson_progress(
  uuid, uuid, boolean, integer, text, integer, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_lesson_progress(
  uuid, uuid, boolean, integer, text, integer, jsonb
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_instructor_create_course_community(
  UUID, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_create_course_community(
  UUID, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_instructor_broadcast_course_message(
  UUID, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_broadcast_course_message(
  UUID, TEXT, TEXT, BOOLEAN
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_community_hub() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_community_hub() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_messaging_hub() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_messaging_hub() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_announcements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_announcements() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_student_request_certificate(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_student_request_certificate(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_instructor_review_certificate(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_review_certificate(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_certificates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_certificates() TO authenticated;

-- Internal private.* helpers & trigger functions: revoke from PUBLIC, anon, authenticated
REVOKE ALL ON FUNCTION private.notify_super_admins(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.notify_course_instructors(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.merge_watched_ranges(JSONB, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_course_admin_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_lesson_admin_moderation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_lesson_delete_and_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_resource_admin_moderation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_resource_delete_moderation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_lesson_completion_watch_threshold() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_community_post_moderation_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.publish_lessons_on_course_publish() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.handle_message_inserted() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 14. PERFORMANCE: Add missing FK B-tree indexes & drop duplicate unique index
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_community_attachments_post_id
  ON public.community_attachments (post_id);

CREATE INDEX IF NOT EXISTS idx_message_attachments_message_id
  ON public.message_attachments (message_id);

CREATE INDEX IF NOT EXISTS idx_conversations_course_id
  ON public.conversations (course_id);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_lesson_id
  ON public.lesson_progress (lesson_id);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_course_id
  ON public.lesson_progress (course_id);

CREATE INDEX IF NOT EXISTS idx_enrollment_disputes_request_id
  ON public.enrollment_disputes (enrollment_request_id);

CREATE INDEX IF NOT EXISTS idx_course_community_posts_author_id
  ON public.course_community_posts (author_id);

CREATE INDEX IF NOT EXISTS idx_community_comments_course_id
  ON public.community_comments (course_id);

CREATE INDEX IF NOT EXISTS idx_community_comments_author_id
  ON public.community_comments (author_id);

CREATE INDEX IF NOT EXISTS idx_course_reviews_student_id
  ON public.course_reviews (student_id);

CREATE INDEX IF NOT EXISTS idx_lesson_revisions_course_id
  ON public.lesson_revisions (course_id);

CREATE INDEX IF NOT EXISTS idx_course_proposals_discipline_id
  ON public.course_proposals (discipline_id);

CREATE INDEX IF NOT EXISTS idx_admin_audit_events_actor_id
  ON public.admin_audit_events (actor_id);

CREATE INDEX IF NOT EXISTS idx_admin_audit_events_course_id
  ON public.admin_audit_events (course_id);

CREATE INDEX IF NOT EXISTS idx_content_moderation_events_actor_id
  ON public.content_moderation_events (actor_id);

-- Drop duplicate unique index on certificates (covered by UNIQUE (student_id, course_id) in 0002)
DROP INDEX IF EXISTS public.idx_certificates_student_course_unique;

-- -----------------------------------------------------------------------------
-- 15. PERFORMANCE + PRIVACY: Single-roundtrip public catalog RPC (Phase 2 ready)
--     Returns disciplines, published courses, modules, published non-hidden lessons
--     (masking paid video URLs for non-preview lessons), payment settings,
--     course_instructors, and non-PII instructor directory (NO emails).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_public_catalog()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH pub_courses AS (
    SELECT c.*
    FROM public.courses c
    WHERE c.status = 'published'
      AND c.is_suspended = false
  )
  SELECT jsonb_build_object(
    'disciplines', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d.id,
          'slug', d.slug,
          'name_ar', d.name_ar,
          'name_en', d.name_en,
          'short_description_ar', d.short_description_ar,
          'short_description_en', d.short_description_en,
          'overview_ar', d.overview_ar,
          'overview_en', d.overview_en,
          'highlights', d.highlights,
          'icon_name', d.icon_name,
          'accent', d.accent,
          'featured', d.featured,
          'is_active', d.is_active,
          'created_at', d.created_at
        ) ORDER BY d.created_at ASC
      )
      FROM public.disciplines d
      WHERE d.is_active = true
    ), '[]'::jsonb),

    'courses', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'slug', c.slug,
          'code', c.code,
          'discipline_id', c.discipline_id,
          'title_ar', c.title_ar,
          'title_en', c.title_en,
          'short_description_ar', c.short_description_ar,
          'short_description_en', c.short_description_en,
          'full_description_ar', c.full_description_ar,
          'full_description_en', c.full_description_en,
          'level', c.level,
          'duration_ar', c.duration_ar,
          'duration_en', c.duration_en,
          'language', c.language,
          'thumbnail_url', c.thumbnail_url,
          'accent', c.accent,
          'featured', c.featured,
          'status', c.status,
          'is_suspended', c.is_suspended,
          'what_you_will_learn', c.what_you_will_learn,
          'objectives', c.objectives,
          'requirements', c.requirements,
          'target_audience', c.target_audience,
          'created_at', c.created_at
        ) ORDER BY c.created_at DESC
      )
      FROM pub_courses c
    ), '[]'::jsonb),

    'modules', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'course_id', m.course_id,
          'title_ar', m.title_ar,
          'title_en', m.title_en,
          'description_ar', m.description_ar,
          'description_en', m.description_en,
          'sort_order', m.sort_order
        ) ORDER BY m.sort_order ASC
      )
      FROM public.course_modules m
      JOIN pub_courses c ON c.id = m.course_id
    ), '[]'::jsonb),

    'lessons', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'course_id', l.course_id,
          'module_id', l.module_id,
          'title_ar', l.title_ar,
          'title_en', l.title_en,
          'short_description_ar', l.short_description_ar,
          'short_description_en', l.short_description_en,
          'description_ar', l.description_ar,
          'description_en', l.description_en,
          'duration_minutes', l.duration_minutes,
          'duration_seconds', l.duration_seconds,
          'lesson_type', l.lesson_type,
          'video_provider', l.video_provider,
          'video_url', CASE WHEN l.is_preview OR private.is_super_admin() OR private.is_assigned_instructor(l.course_id) OR private.is_active_student_in_course(l.course_id) THEN l.video_url ELSE NULL END,
          'video_source_id', CASE WHEN l.is_preview OR private.is_super_admin() OR private.is_assigned_instructor(l.course_id) OR private.is_active_student_in_course(l.course_id) THEN l.video_source_id ELSE '' END,
          'video_ref', CASE WHEN l.is_preview OR private.is_super_admin() OR private.is_assigned_instructor(l.course_id) OR private.is_active_student_in_course(l.course_id) THEN l.video_ref ELSE NULL END,
          'poster_url', l.poster_url,
          'materials_note_ar', l.materials_note_ar,
          'materials_note_en', l.materials_note_en,
          'is_preview', l.is_preview,
          'sort_order', l.sort_order,
          'status', l.status
        ) ORDER BY l.sort_order ASC
      )
      FROM public.lessons l
      JOIN pub_courses c ON c.id = l.course_id
      WHERE l.status = 'published'
        AND COALESCE(l.is_hidden_by_admin, false) = false
    ), '[]'::jsonb),

    'payment_settings', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'course_id', ps.course_id,
          'is_free', ps.is_free,
          'price_amount', ps.price_amount,
          'currency', ps.currency,
          'payment_methods', ps.payment_methods,
          'payment_instructions_ar', ps.payment_instructions_ar,
          'payment_instructions_en', ps.payment_instructions_en,
          'enrollment_open', ps.enrollment_open
        )
      )
      FROM public.course_payment_settings ps
      JOIN pub_courses c ON c.id = ps.course_id
    ), '[]'::jsonb),

    'course_instructors', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'course_id', ci.course_id,
          'instructor_id', ci.instructor_id,
          'role', ci.role,
          'can_confirm_payments', ci.can_confirm_payments
        )
      )
      FROM public.course_instructors ci
      JOIN pub_courses c ON c.id = ci.course_id
    ), '[]'::jsonb),

    'instructors', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'user_id', p.id,
          'slug', ip.slug,
          'full_name_ar', p.full_name_ar,
          'full_name_en', p.full_name_en,
          'initials', p.initials,
          'avatar_url', p.avatar_url,
          'bio_ar', p.bio_ar,
          'bio_en', p.bio_en,
          'account_status', p.account_status,
          'title_ar', ip.title_ar,
          'title_en', ip.title_en,
          'short_bio_ar', ip.short_bio_ar,
          'short_bio_en', ip.short_bio_en,
          'biography_ar', ip.biography_ar,
          'biography_en', ip.biography_en,
          'expertise', ip.expertise,
          'experience', ip.experience,
          'social_links', ip.social_links,
          'accent', ip.accent,
          'featured', ip.featured,
          'created_at', ip.created_at
        ) ORDER BY ip.created_at ASC
      )
      FROM public.instructor_profiles ip
      JOIN public.profiles p ON p.id = ip.user_id
      WHERE p.account_status = 'active'
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.rpc_get_public_catalog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_public_catalog() TO anon, authenticated;
