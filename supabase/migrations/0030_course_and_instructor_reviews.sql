-- =============================================================================
-- ATHAR ACADEMY — Migration 0030
-- Course & Instructor Reviews System (Schema Extensions, Strict RLS & RPCs)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend public.course_reviews with instructor rating & comment columns
--    Note: Migration 0002 already defines UNIQUE (course_id, student_id) and
--    idx_course_reviews_course (course_id, status) and updated_at.
-- -----------------------------------------------------------------------------
ALTER TABLE public.course_reviews
  ADD COLUMN IF NOT EXISTS instructor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS instructor_rating integer,
  ADD COLUMN IF NOT EXISTS instructor_comment text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'course_reviews_instructor_rating_check'
      AND conrelid = 'public.course_reviews'::regclass
  ) THEN
    ALTER TABLE public.course_reviews
      ADD CONSTRAINT course_reviews_instructor_rating_check
      CHECK (instructor_rating IS NULL OR (instructor_rating >= 1 AND instructor_rating <= 5));
  END IF;
END;
$$;

-- Lookup indexes (idx_course_reviews_course on (course_id, status) already exists from 0002)
CREATE INDEX IF NOT EXISTS idx_course_reviews_instructor_status
  ON public.course_reviews (instructor_id, status);

CREATE INDEX IF NOT EXISTS idx_course_reviews_student_id
  ON public.course_reviews (student_id);

-- -----------------------------------------------------------------------------
-- 2. Tighten RLS on public.course_reviews
--    - Keep public SELECT of approved reviews (plus student own, assigned
--      instructor, and super_admin).
--    - Lock down direct student INSERT so all student review writes go through
--      public.rpc_upsert_course_review (strict enrollment & validation checks).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "course_reviews_select" ON public.course_reviews;
CREATE POLICY "course_reviews_select"
  ON public.course_reviews FOR SELECT
  TO anon, authenticated
  USING (
    status = 'approved'
    OR student_id = (SELECT auth.uid())
    OR private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
  );

DROP POLICY IF EXISTS "course_reviews_student_insert" ON public.course_reviews;

DROP POLICY IF EXISTS "course_reviews_admin_manage" ON public.course_reviews;
CREATE POLICY "course_reviews_admin_manage"
  ON public.course_reviews FOR ALL
  TO authenticated
  USING (private.is_super_admin())
  WITH CHECK (private.is_super_admin());

-- -----------------------------------------------------------------------------
-- 3. RPC 1: public.rpc_upsert_course_review
--    Strictly restricted to actively enrolled students with active profiles.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_upsert_course_review(
  p_course_id uuid,
  p_rating integer,
  p_comment text DEFAULT '',
  p_instructor_rating integer DEFAULT NULL,
  p_instructor_comment text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_course record;
  v_instructor_id uuid;
  v_existing_status text;
  v_is_new boolean := false;
  v_next_status text;
  v_comment text;
  v_instructor_comment text;
  v_review_id uuid;
  v_inst record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول لتقييم الدورة / Authentication required to submit a review.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'حسابك غير نشط حاليًا / Your account is not active.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_course_id IS NULL THEN
    RAISE EXCEPTION 'معرّف الدورة مطلوب / Course ID is required.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT private.is_active_student_in_course(p_course_id) THEN
    RAISE EXCEPTION 'يمكن فقط للطلاب المسجّلين حاليًا في هذه الدورة إرسال تقييم / Only actively enrolled students can review this course.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT id, title_ar, title_en
  INTO v_course
  FROM public.courses
  WHERE id = p_course_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الدورة غير موجودة / Course not found.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'يجب أن يكون تقييم الدورة بين 1 و 5 نجوم / Course rating must be between 1 and 5.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_instructor_rating IS NOT NULL AND (p_instructor_rating < 1 OR p_instructor_rating > 5) THEN
    RAISE EXCEPTION 'يجب أن يكون تقييم المدرب بين 1 و 5 نجوم / Instructor rating must be between 1 and 5.'
      USING ERRCODE = 'P0001';
  END IF;

  v_comment := btrim(COALESCE(p_comment, ''));
  IF char_length(v_comment) > 1500 THEN
    RAISE EXCEPTION 'تعليق الدورة يجب ألا يتجاوز 1500 حرف / Course review comment must not exceed 1500 characters.'
      USING ERRCODE = 'P0001';
  END IF;

  v_instructor_comment := btrim(COALESCE(p_instructor_comment, ''));
  IF char_length(v_instructor_comment) > 1000 THEN
    RAISE EXCEPTION 'تعليق المدرب يجب ألا يتجاوز 1000 حرف / Instructor review comment must not exceed 1000 characters.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Resolve Lead Instructor (fallback to earliest assigned instructor)
  SELECT ci.instructor_id
  INTO v_instructor_id
  FROM public.course_instructors ci
  WHERE ci.course_id = p_course_id
  ORDER BY (ci.role = 'lead') DESC, ci.created_at ASC
  LIMIT 1;

  -- Check if a review already exists for (course_id, student_id)
  SELECT cr.status
  INTO v_existing_status
  FROM public.course_reviews cr
  WHERE cr.course_id = p_course_id
    AND cr.student_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    v_is_new := true;
    v_next_status := 'approved';
  ELSIF v_existing_status IN ('hidden', 'rejected') THEN
    -- Previously moderated/hidden by admin: require admin re-approval on re-edit
    v_next_status := 'pending';
  ELSE
    v_next_status := 'approved';
  END IF;

  INSERT INTO public.course_reviews (
    course_id,
    student_id,
    rating,
    comment,
    instructor_id,
    instructor_rating,
    instructor_comment,
    status,
    updated_at
  )
  VALUES (
    p_course_id,
    v_uid,
    p_rating,
    v_comment,
    v_instructor_id,
    p_instructor_rating,
    v_instructor_comment,
    v_next_status,
    now()
  )
  ON CONFLICT (course_id, student_id) DO UPDATE SET
    rating = EXCLUDED.rating,
    comment = EXCLUDED.comment,
    instructor_id = EXCLUDED.instructor_id,
    instructor_rating = EXCLUDED.instructor_rating,
    instructor_comment = EXCLUDED.instructor_comment,
    status = EXCLUDED.status,
    updated_at = now()
  RETURNING id INTO v_review_id;

  -- Notify course instructor(s) on new review insert
  IF v_is_new THEN
    FOR v_inst IN
      SELECT DISTINCT ci.instructor_id
      FROM public.course_instructors ci
      JOIN public.profiles p ON p.id = ci.instructor_id
      WHERE ci.course_id = p_course_id
        AND p.account_status = 'active'
        AND ci.instructor_id <> v_uid
    LOOP
      INSERT INTO public.notifications (
        user_id,
        kind,
        title_ar,
        title_en,
        body_ar,
        body_en,
        target_path
      )
      VALUES (
        v_inst.instructor_id,
        'update',
        'تقييم جديد لدورتك',
        'New Course Review Received',
        format('أضاف طالب تقييمًا جديدًا (%s/5) لدورة "%s".', p_rating, v_course.title_ar),
        format('A student submitted a new review (%s/5) for "%s".', p_rating, v_course.title_en),
        '/instructor/courses'
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'review_id', v_review_id,
    'status', v_next_status,
    'rating', p_rating,
    'instructor_rating', p_instructor_rating
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_upsert_course_review(uuid, integer, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_course_review(uuid, integer, text, integer, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. RPC 2: public.rpc_get_course_reviews
--    Publicly callable (anon + authenticated). Never exposes student email.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_course_reviews(p_course_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_summary jsonb;
  v_reviews jsonb;
  v_my_review jsonb;
  v_can_review boolean := false;
BEGIN
  IF p_course_id IS NULL THEN
    RETURN jsonb_build_object(
      'summary', jsonb_build_object(
        'course_avg_rating', 0,
        'course_review_count', 0,
        'instructor_avg_rating', 0,
        'instructor_review_count', 0,
        'star_distribution', jsonb_build_object('5', 0, '4', 0, '3', 0, '2', 0, '1', 0)
      ),
      'reviews', '[]'::jsonb,
      'my_review', NULL,
      'can_review', false
    );
  END IF;

  SELECT jsonb_build_object(
    'course_avg_rating', COALESCE(ROUND(AVG(r.rating)::numeric, 2), 0),
    'course_review_count', COUNT(*)::integer,
    'instructor_avg_rating', COALESCE(ROUND(AVG(r.instructor_rating) FILTER (WHERE r.instructor_rating IS NOT NULL)::numeric, 2), 0),
    'instructor_review_count', COUNT(r.instructor_rating)::integer,
    'star_distribution', jsonb_build_object(
      '5', COUNT(*) FILTER (WHERE r.rating = 5)::integer,
      '4', COUNT(*) FILTER (WHERE r.rating = 4)::integer,
      '3', COUNT(*) FILTER (WHERE r.rating = 3)::integer,
      '2', COUNT(*) FILTER (WHERE r.rating = 2)::integer,
      '1', COUNT(*) FILTER (WHERE r.rating = 1)::integer
    )
  )
  INTO v_summary
  FROM public.course_reviews r
  WHERE r.course_id = p_course_id
    AND r.status = 'approved';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'course_id', r.course_id,
        'student_id', r.student_id,
        'student_name_ar', COALESCE(p.full_name_ar, ''),
        'student_name_en', COALESCE(p.full_name_en, ''),
        'student_initials', COALESCE(p.initials, 'AA'),
        'rating', r.rating,
        'comment', r.comment,
        'instructor_id', r.instructor_id,
        'instructor_rating', r.instructor_rating,
        'instructor_comment', r.instructor_comment,
        'created_at', r.created_at,
        'updated_at', r.updated_at,
        'is_own', (v_uid IS NOT NULL AND r.student_id = v_uid)
      )
      ORDER BY r.updated_at DESC, r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_reviews
  FROM public.course_reviews r
  LEFT JOIN public.profiles p ON p.id = r.student_id
  WHERE r.course_id = p_course_id
    AND r.status = 'approved';

  IF v_uid IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', r.id,
      'course_id', r.course_id,
      'student_id', r.student_id,
      'student_name_ar', COALESCE(p.full_name_ar, ''),
      'student_name_en', COALESCE(p.full_name_en, ''),
      'student_initials', COALESCE(p.initials, 'AA'),
      'rating', r.rating,
      'comment', r.comment,
      'instructor_id', r.instructor_id,
      'instructor_rating', r.instructor_rating,
      'instructor_comment', r.instructor_comment,
      'status', r.status,
      'created_at', r.created_at,
      'updated_at', r.updated_at,
      'is_own', true
    )
    INTO v_my_review
    FROM public.course_reviews r
    LEFT JOIN public.profiles p ON p.id = r.student_id
    WHERE r.course_id = p_course_id
      AND r.student_id = v_uid
    LIMIT 1;

    v_can_review := private.is_active_student_in_course(p_course_id);
  ELSE
    v_my_review := NULL;
    v_can_review := false;
  END IF;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'reviews', v_reviews,
    'my_review', v_my_review,
    'can_review', v_can_review
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_course_reviews(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_course_reviews(uuid) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. RPC 3: public.rpc_get_instructor_rating_summary
--    Aggregates approved reviews with instructor_rating for a given instructor.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_instructor_rating_summary(p_instructor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_avg numeric;
  v_count integer;
  v_dist jsonb;
  v_reviews jsonb;
BEGIN
  IF p_instructor_id IS NULL THEN
    RETURN jsonb_build_object(
      'avg_rating', 0,
      'review_count', 0,
      'star_distribution', jsonb_build_object('5', 0, '4', 0, '3', 0, '2', 0, '1', 0),
      'reviews', '[]'::jsonb
    );
  END IF;

  SELECT
    COALESCE(ROUND(AVG(r.instructor_rating)::numeric, 2), 0),
    COUNT(*)::integer,
    jsonb_build_object(
      '5', COUNT(*) FILTER (WHERE r.instructor_rating = 5)::integer,
      '4', COUNT(*) FILTER (WHERE r.instructor_rating = 4)::integer,
      '3', COUNT(*) FILTER (WHERE r.instructor_rating = 3)::integer,
      '2', COUNT(*) FILTER (WHERE r.instructor_rating = 2)::integer,
      '1', COUNT(*) FILTER (WHERE r.instructor_rating = 1)::integer
    )
  INTO v_avg, v_count, v_dist
  FROM public.course_reviews r
  WHERE r.instructor_id = p_instructor_id
    AND r.status = 'approved'
    AND r.instructor_rating IS NOT NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'course_id', sub.course_id,
        'course_title_ar', sub.course_title_ar,
        'course_title_en', sub.course_title_en,
        'course_slug', sub.course_slug,
        'student_name_ar', sub.student_name_ar,
        'student_name_en', sub.student_name_en,
        'student_initials', sub.student_initials,
        'instructor_rating', sub.instructor_rating,
        'instructor_comment', sub.instructor_comment,
        'rating', sub.rating,
        'comment', sub.comment,
        'created_at', sub.created_at
      )
      ORDER BY sub.updated_at DESC, sub.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_reviews
  FROM (
    SELECT
      r.id,
      r.course_id,
      COALESCE(c.title_ar, '') AS course_title_ar,
      COALESCE(c.title_en, '') AS course_title_en,
      COALESCE(c.slug, '') AS course_slug,
      COALESCE(p.full_name_ar, '') AS student_name_ar,
      COALESCE(p.full_name_en, '') AS student_name_en,
      COALESCE(p.initials, 'AA') AS student_initials,
      r.instructor_rating,
      r.instructor_comment,
      r.rating,
      r.comment,
      r.created_at,
      r.updated_at
    FROM public.course_reviews r
    LEFT JOIN public.courses c ON c.id = r.course_id
    LEFT JOIN public.profiles p ON p.id = r.student_id
    WHERE r.instructor_id = p_instructor_id
      AND r.status = 'approved'
      AND r.instructor_rating IS NOT NULL
    ORDER BY r.updated_at DESC, r.created_at DESC
    LIMIT 20
  ) AS sub;

  RETURN jsonb_build_object(
    'avg_rating', v_avg,
    'review_count', v_count,
    'star_distribution', v_dist,
    'reviews', v_reviews
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_instructor_rating_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_instructor_rating_summary(uuid) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC 4: public.rpc_get_all_course_rating_summaries
--    Returns a JSONB map keyed by course_id for all courses with >= 1 approved review.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_all_course_rating_summaries()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_object_agg(
      agg.course_id::text,
      jsonb_build_object(
        'course_avg_rating', agg.course_avg_rating,
        'course_review_count', agg.course_review_count,
        'instructor_avg_rating', agg.instructor_avg_rating,
        'instructor_review_count', agg.instructor_review_count
      )
    ),
    '{}'::jsonb
  )
  FROM (
    SELECT
      r.course_id,
      COALESCE(ROUND(AVG(r.rating)::numeric, 2), 0) AS course_avg_rating,
      COUNT(*)::integer AS course_review_count,
      COALESCE(ROUND(AVG(r.instructor_rating) FILTER (WHERE r.instructor_rating IS NOT NULL)::numeric, 2), 0) AS instructor_avg_rating,
      COUNT(r.instructor_rating)::integer AS instructor_review_count
    FROM public.course_reviews r
    WHERE r.status = 'approved'
    GROUP BY r.course_id
    HAVING COUNT(*) >= 1
  ) AS agg;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_all_course_rating_summaries() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_all_course_rating_summaries() TO anon, authenticated;
