-- ============================================================================
-- Migration 0021:
-- 1. Drop legacy 16-param overload of rpc_instructor_publish_lesson_change
--    (eliminates PostgREST PGRST203 HTTP 300 ambiguity).
-- 2. Auto-publish course lessons when Super Admin publishes a course.
-- ============================================================================

-- 1. Drop legacy 16-parameter overload (keep only the 18-parameter version from 0017)
DROP FUNCTION IF EXISTS public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN
);

REVOKE ALL ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_publish_lesson_change(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT
) TO authenticated;

-- 2. Automatically publish draft/approved lessons whenever a course is published by Admin
CREATE OR REPLACE FUNCTION private.publish_lessons_on_course_publish()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    UPDATE public.lessons
    SET status = 'published', updated_at = now()
    WHERE course_id = NEW.id
      AND COALESCE(is_hidden_by_admin, false) = false
      AND status IN ('draft', 'pending_approval', 'approved');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publish_lessons_on_course_publish ON public.courses;
CREATE TRIGGER trg_publish_lessons_on_course_publish
  AFTER UPDATE OF status ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION private.publish_lessons_on_course_publish();
