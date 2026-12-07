-- =============================================================================
-- ATHAR ACADEMY — Migration 0031
-- Video Content Protection Events, Rate-Limited Logging RPC & Staff Summary RPC
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.content_protection_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id UUID REFERENCES public.lessons(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('screenshot_key', 'tab_hidden', 'context_menu', 'devtools')),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_content_protection_events_course_created
  ON public.content_protection_events (course_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_protection_events_student_created
  ON public.content_protection_events (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_protection_events_lesson_id
  ON public.content_protection_events (lesson_id)
  WHERE lesson_id IS NOT NULL;

ALTER TABLE public.content_protection_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.content_protection_events FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.content_protection_events FROM authenticated;
GRANT SELECT ON public.content_protection_events TO authenticated;

DROP POLICY IF EXISTS "content_protection_events_select_admin" ON public.content_protection_events;
CREATE POLICY "content_protection_events_select_admin"
  ON public.content_protection_events FOR SELECT
  TO authenticated
  USING (private.is_super_admin());

DROP POLICY IF EXISTS "content_protection_events_select_instructor" ON public.content_protection_events;
CREATE POLICY "content_protection_events_select_instructor"
  ON public.content_protection_events FOR SELECT
  TO authenticated
  USING (private.is_assigned_instructor(course_id));

DROP POLICY IF EXISTS "content_protection_events_select_student_own" ON public.content_protection_events;
CREATE POLICY "content_protection_events_select_student_own"
  ON public.content_protection_events FOR SELECT
  TO authenticated
  USING (student_id = (SELECT auth.uid()));

-- -----------------------------------------------------------------------------
-- RPC: Log a content protection event (student-only, silent no-op if unauthorized
-- or rate-limited to max 30 events per user per 10 minutes)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_log_content_protection_event(
  p_course_id UUID,
  p_lesson_id UUID,
  p_event_type TEXT,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_recent_count INTEGER := 0;
  v_safe_lesson_id UUID := NULL;
  v_safe_ua TEXT := NULL;
BEGIN
  IF v_uid IS NULL OR p_course_id IS NULL THEN
    RETURN;
  END IF;

  IF p_event_type IS NULL OR p_event_type NOT IN ('screenshot_key', 'tab_hidden', 'context_menu', 'devtools') THEN
    RETURN;
  END IF;

  IF NOT private.is_active_student_in_course(p_course_id) THEN
    RETURN;
  END IF;

  SELECT COUNT(*)
  INTO v_recent_count
  FROM public.content_protection_events
  WHERE student_id = v_uid
    AND created_at >= now() - INTERVAL '10 minutes';

  IF v_recent_count >= 30 THEN
    RETURN;
  END IF;

  IF p_lesson_id IS NOT NULL THEN
    SELECT id INTO v_safe_lesson_id
    FROM public.lessons
    WHERE id = p_lesson_id AND course_id = p_course_id;
  END IF;

  v_safe_ua := LEFT(NULLIF(BTRIM(COALESCE(p_user_agent, '')), ''), 300);

  INSERT INTO public.content_protection_events (
    student_id,
    course_id,
    lesson_id,
    event_type,
    user_agent
  )
  VALUES (
    v_uid,
    p_course_id,
    v_safe_lesson_id,
    p_event_type,
    v_safe_ua
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_log_content_protection_event(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_log_content_protection_event(UUID, UUID, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC: Fetch aggregated content protection summary for Super Admin (all courses)
-- or Assigned Instructor (their assigned courses only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_content_protection_summary(
  p_course_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_is_admin BOOLEAN := false;
  v_result JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  v_is_admin := private.is_super_admin();

  IF p_course_id IS NOT NULL AND NOT v_is_admin AND NOT private.is_assigned_instructor(p_course_id) THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(agg)), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      e.student_id,
      COALESCE(p.full_name_ar, '') AS student_name_ar,
      COALESCE(p.full_name_en, '') AS student_name_en,
      COALESCE(p.email, '') AS student_email,
      e.course_id,
      COALESCE(c.code, '') AS course_code,
      COALESCE(c.title_ar, '') AS course_title_ar,
      COALESCE(c.title_en, '') AS course_title_en,
      COUNT(*) FILTER (WHERE e.event_type = 'screenshot_key')::INTEGER AS screenshot_key_count,
      COUNT(*) FILTER (WHERE e.event_type = 'tab_hidden')::INTEGER AS tab_hidden_count,
      COUNT(*) FILTER (WHERE e.event_type = 'context_menu')::INTEGER AS context_menu_count,
      COUNT(*) FILTER (WHERE e.event_type = 'devtools')::INTEGER AS devtools_count,
      COUNT(*)::INTEGER AS total_count,
      MAX(e.created_at) AS last_event_at
    FROM public.content_protection_events e
    JOIN public.profiles p ON p.id = e.student_id
    JOIN public.courses c ON c.id = e.course_id
    WHERE (p_course_id IS NULL OR e.course_id = p_course_id)
      AND (v_is_admin OR private.is_assigned_instructor(e.course_id))
    GROUP BY
      e.student_id,
      p.full_name_ar,
      p.full_name_en,
      p.email,
      e.course_id,
      c.code,
      c.title_ar,
      c.title_en
    ORDER BY COUNT(*) DESC, MAX(e.created_at) DESC
    LIMIT 200
  ) AS agg;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_content_protection_summary(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_content_protection_summary(UUID) TO authenticated;
