-- =============================================================================
-- ATHAR ACADEMY — Migration 0029: Promo Codes & Discount Redemption System
-- Idempotent, Race-Safe, Strict RLS, Rate-Limited Validation & Atomic Snapshots
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Core Tables: promo_codes, promo_code_redemptions, promo_validation_attempts
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code = upper(btrim(code)) AND btrim(code) <> ''),
  description_ar text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  discount_percent numeric(5, 2) NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
  assigned_instructor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  scope text NOT NULL DEFAULT 'all_courses' CHECK (scope IN ('all_courses', 'instructor_courses')),
  max_unique_students integer NOT NULL CHECK (max_unique_students > 0),
  max_courses_per_student integer NOT NULL DEFAULT 1 CHECK (max_courses_per_student > 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_codes_valid_window CHECK (expires_at > starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_codes_upper_code
  ON public.promo_codes (upper(code));

CREATE INDEX IF NOT EXISTS idx_promo_codes_assigned_instructor
  ON public.promo_codes (assigned_instructor_id)
  WHERE assigned_instructor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_promo_codes_active_window
  ON public.promo_codes (is_active, starts_at, expires_at);

CREATE TABLE IF NOT EXISTS public.promo_code_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL REFERENCES public.promo_codes(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  enrollment_request_id uuid REFERENCES public.enrollment_requests(id) ON DELETE SET NULL,
  original_price numeric(10, 2) NOT NULL CHECK (original_price >= 0),
  discount_percent numeric(5, 2) NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
  discount_amount numeric(10, 2) NOT NULL CHECK (discount_amount >= 0),
  final_price numeric(10, 2) NOT NULL CHECK (final_price >= 0),
  currency text NOT NULL DEFAULT 'EGP' CHECK (currency IN ('EGP', 'USD', 'SAR')),
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_code_status
  ON public.promo_code_redemptions (promo_code_id, status);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_code_student_status
  ON public.promo_code_redemptions (promo_code_id, student_id, status);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_enrollment_req
  ON public.promo_code_redemptions (enrollment_request_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_redemptions_unique_applied
  ON public.promo_code_redemptions (promo_code_id, student_id, course_id)
  WHERE status = 'applied';

CREATE TABLE IF NOT EXISTS public.promo_validation_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_validation_attempts_user_time
  ON public.promo_validation_attempts (user_id, attempted_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Extend public.enrollment_requests with nullable promo snapshot columns
-- -----------------------------------------------------------------------------

ALTER TABLE public.enrollment_requests
  ADD COLUMN IF NOT EXISTS promo_code_id uuid REFERENCES public.promo_codes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promo_code_snapshot text,
  ADD COLUMN IF NOT EXISTS original_price_snapshot numeric(10, 2),
  ADD COLUMN IF NOT EXISTS discount_percent_snapshot numeric(5, 2),
  ADD COLUMN IF NOT EXISTS discount_amount_snapshot numeric(10, 2);

CREATE INDEX IF NOT EXISTS idx_enrollment_requests_promo_code
  ON public.enrollment_requests (promo_code_id)
  WHERE promo_code_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Strict Row Level Security & Privilege Revocation
-- -----------------------------------------------------------------------------

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_code_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_validation_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.promo_codes FROM anon;
REVOKE ALL ON public.promo_code_redemptions FROM anon;
REVOKE ALL ON public.promo_validation_attempts FROM PUBLIC, anon, authenticated;

-- promo_codes policies:
--   Super Admin: full access
--   Instructors: SELECT ONLY rows assigned to them
--   Students: NO direct table access (must use rpc_validate_promo_code)
DROP POLICY IF EXISTS "promo_codes_super_admin_all" ON public.promo_codes;
CREATE POLICY "promo_codes_super_admin_all"
  ON public.promo_codes
  FOR ALL
  TO authenticated
  USING (private.is_super_admin())
  WITH CHECK (private.is_super_admin());

DROP POLICY IF EXISTS "promo_codes_instructor_select_assigned" ON public.promo_codes;
CREATE POLICY "promo_codes_instructor_select_assigned"
  ON public.promo_codes
  FOR SELECT
  TO authenticated
  USING (
    assigned_instructor_id = (SELECT auth.uid())
    AND private.is_active_instructor()
  );

-- promo_code_redemptions policies:
--   Super Admin: full access
--   Students: SELECT own rows
--   Instructors: SELECT rows for their assigned courses OR their assigned promo codes
DROP POLICY IF EXISTS "promo_redemptions_super_admin_all" ON public.promo_code_redemptions;
CREATE POLICY "promo_redemptions_super_admin_all"
  ON public.promo_code_redemptions
  FOR ALL
  TO authenticated
  USING (private.is_super_admin())
  WITH CHECK (private.is_super_admin());

DROP POLICY IF EXISTS "promo_redemptions_student_select_own" ON public.promo_code_redemptions;
CREATE POLICY "promo_redemptions_student_select_own"
  ON public.promo_code_redemptions
  FOR SELECT
  TO authenticated
  USING (student_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "promo_redemptions_instructor_select_scoped" ON public.promo_code_redemptions;
CREATE POLICY "promo_redemptions_instructor_select_scoped"
  ON public.promo_code_redemptions
  FOR SELECT
  TO authenticated
  USING (
    private.is_assigned_instructor(course_id)
    OR EXISTS (
      SELECT 1
      FROM public.promo_codes pc
      WHERE pc.id = promo_code_redemptions.promo_code_id
        AND pc.assigned_instructor_id = (SELECT auth.uid())
        AND private.is_active_instructor()
    )
  );

-- promo_validation_attempts: internal rate-limit log (accessed via SECURITY DEFINER RPC only)
DROP POLICY IF EXISTS "promo_validation_attempts_super_admin_select" ON public.promo_validation_attempts;
CREATE POLICY "promo_validation_attempts_super_admin_select"
  ON public.promo_validation_attempts
  FOR SELECT
  TO authenticated
  USING (private.is_super_admin());

-- -----------------------------------------------------------------------------
-- 4. Transactional RPCs (SECURITY DEFINER, SET search_path = public)
-- -----------------------------------------------------------------------------

-- 4.1 Admin Upsert Promo Code
CREATE OR REPLACE FUNCTION public.rpc_admin_upsert_promo_code(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_discount_percent numeric DEFAULT NULL,
  p_max_unique_students integer DEFAULT NULL,
  p_max_courses_per_student integer DEFAULT 1,
  p_expires_at timestamptz DEFAULT NULL,
  p_starts_at timestamptz DEFAULT now(),
  p_assigned_instructor_id uuid DEFAULT NULL,
  p_scope text DEFAULT 'all_courses',
  p_description_ar text DEFAULT '',
  p_description_en text DEFAULT '',
  p_is_active boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text;
  v_scope text;
  v_starts_at timestamptz;
  v_max_courses integer;
  v_existing public.promo_codes%ROWTYPE;
  v_prev_instructor_id uuid := NULL;
  v_row public.promo_codes%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin authorization required';
  END IF;

  v_code := upper(btrim(COALESCE(p_code, '')));
  IF v_code = '' OR length(v_code) < 2 OR length(v_code) > 40 THEN
    RAISE EXCEPTION 'Promo code must be between 2 and 40 characters.';
  END IF;
  IF v_code !~ '^[A-Z0-9_-]+$' THEN
    RAISE EXCEPTION 'Promo code may only contain uppercase letters, numbers, hyphens, and underscores.';
  END IF;

  IF p_discount_percent IS NULL OR p_discount_percent <= 0 OR p_discount_percent > 100 THEN
    RAISE EXCEPTION 'Discount percent must be greater than 0 and at most 100.';
  END IF;

  IF p_max_unique_students IS NULL OR p_max_unique_students <= 0 THEN
    RAISE EXCEPTION 'Maximum unique students must be greater than 0.';
  END IF;

  v_max_courses := COALESCE(p_max_courses_per_student, 1);
  IF v_max_courses <= 0 THEN
    RAISE EXCEPTION 'Maximum courses per student must be greater than 0.';
  END IF;

  v_starts_at := COALESCE(p_starts_at, now());
  IF p_expires_at IS NULL OR p_expires_at <= v_starts_at THEN
    RAISE EXCEPTION 'Expiration timestamp must be later than the start timestamp.';
  END IF;

  v_scope := COALESCE(NULLIF(btrim(COALESCE(p_scope, '')), ''), 'all_courses');
  IF v_scope NOT IN ('all_courses', 'instructor_courses') THEN
    RAISE EXCEPTION 'Invalid promo code scope. Must be all_courses or instructor_courses.';
  END IF;

  IF v_scope = 'instructor_courses' AND p_assigned_instructor_id IS NULL THEN
    RAISE EXCEPTION 'An assigned instructor is required when scope is instructor_courses.';
  END IF;

  IF p_assigned_instructor_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles pr
      JOIN public.user_roles ur ON ur.user_id = pr.id
      WHERE pr.id = p_assigned_instructor_id
        AND pr.account_status = 'active'
        AND ur.role IN ('instructor', 'super_admin')
    ) THEN
      RAISE EXCEPTION 'Assigned user must be an active instructor or super admin.';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.promo_codes pc
    WHERE upper(pc.code) = v_code
      AND (p_id IS NULL OR pc.id <> p_id)
  ) THEN
    RAISE EXCEPTION 'Promo code "%" already exists.', v_code;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.promo_codes (
      code,
      description_ar,
      description_en,
      discount_percent,
      assigned_instructor_id,
      scope,
      max_unique_students,
      max_courses_per_student,
      starts_at,
      expires_at,
      is_active,
      created_by,
      updated_at
    )
    VALUES (
      v_code,
      btrim(COALESCE(p_description_ar, '')),
      btrim(COALESCE(p_description_en, '')),
      ROUND(p_discount_percent::numeric, 2),
      p_assigned_instructor_id,
      v_scope,
      p_max_unique_students,
      v_max_courses,
      v_starts_at,
      p_expires_at,
      COALESCE(p_is_active, true),
      v_uid,
      now()
    )
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_existing
    FROM public.promo_codes
    WHERE id = p_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Promo code not found.';
    END IF;

    v_prev_instructor_id := v_existing.assigned_instructor_id;

    UPDATE public.promo_codes
    SET
      code = v_code,
      description_ar = btrim(COALESCE(p_description_ar, '')),
      description_en = btrim(COALESCE(p_description_en, '')),
      discount_percent = ROUND(p_discount_percent::numeric, 2),
      assigned_instructor_id = p_assigned_instructor_id,
      scope = v_scope,
      max_unique_students = p_max_unique_students,
      max_courses_per_student = v_max_courses,
      starts_at = v_starts_at,
      expires_at = p_expires_at,
      is_active = COALESCE(p_is_active, true),
      updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_row;
  END IF;

  -- Notify assigned instructor when a promo code is newly assigned to them
  IF v_row.assigned_instructor_id IS NOT NULL
     AND (p_id IS NULL OR v_prev_instructor_id IS DISTINCT FROM v_row.assigned_instructor_id) THEN
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_row.assigned_instructor_id,
      'update',
      'تم تخصيص كود خصم جديد لك',
      'New Promo Code Assigned to You',
      format(
        'تم تخصيص كود الخصم "%s" بنسبة خصم %s%% (بحد أقصى %s طالب) لحملاتك التسويقية.',
        v_row.code,
        regexp_replace(to_char(v_row.discount_percent, 'FM990.00'), '\.?0+$', ''),
        v_row.max_unique_students
      ),
      format(
        'Promo code "%s" (%s%% off, up to %s unique students) has been assigned to you for marketing campaigns.',
        v_row.code,
        regexp_replace(to_char(v_row.discount_percent, 'FM990.00'), '\.?0+$', ''),
        v_row.max_unique_students
      ),
      '/instructor/enrollments'
    );
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- 4.2 Admin Toggle Promo Code Active Status
CREATE OR REPLACE FUNCTION public.rpc_admin_toggle_promo_code(
  p_promo_id uuid,
  p_is_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin authorization required';
  END IF;

  UPDATE public.promo_codes
  SET is_active = COALESCE(p_is_active, false),
      updated_at = now()
  WHERE id = p_promo_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Promo code not found.';
  END IF;
END;
$$;

-- 4.3 Admin List Promo Codes with Live Aggregates
CREATE OR REPLACE FUNCTION public.rpc_admin_get_promo_codes()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin authorization required';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pc.id,
        'code', pc.code,
        'description_ar', pc.description_ar,
        'description_en', pc.description_en,
        'discount_percent', pc.discount_percent,
        'assigned_instructor_id', pc.assigned_instructor_id,
        'assigned_instructor_name_ar', COALESCE(pr.full_name_ar, pr.full_name_en),
        'assigned_instructor_name_en', COALESCE(pr.full_name_en, pr.full_name_ar),
        'assigned_instructor_email', pr.email,
        'scope', pc.scope,
        'max_unique_students', pc.max_unique_students,
        'max_courses_per_student', pc.max_courses_per_student,
        'starts_at', pc.starts_at,
        'expires_at', pc.expires_at,
        'is_active', pc.is_active,
        'created_by', pc.created_by,
        'created_at', pc.created_at,
        'updated_at', pc.updated_at,
        'used_students_count', COALESCE(agg.used_students_count, 0),
        'remaining_students', GREATEST(0, pc.max_unique_students - COALESCE(agg.used_students_count, 0)),
        'total_redemptions', COALESCE(agg.total_redemptions, 0),
        'total_discount_amount', COALESCE(agg.total_discount_amount, 0)
      )
      ORDER BY pc.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.promo_codes pc
  LEFT JOIN public.profiles pr ON pr.id = pc.assigned_instructor_id
  LEFT JOIN (
    SELECT
      r.promo_code_id,
      COUNT(DISTINCT r.student_id) FILTER (WHERE r.status = 'applied')::integer AS used_students_count,
      COUNT(r.id) FILTER (WHERE r.status = 'applied')::integer AS total_redemptions,
      COALESCE(SUM(r.discount_amount) FILTER (WHERE r.status = 'applied'), 0)::numeric(12, 2) AS total_discount_amount
    FROM public.promo_code_redemptions r
    GROUP BY r.promo_code_id
  ) agg ON agg.promo_code_id = pc.id;

  RETURN v_result;
END;
$$;

-- 4.4 Instructor List My Assigned Promo Codes
CREATE OR REPLACE FUNCTION public.rpc_instructor_get_my_promo_codes()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Your account is not active.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pc.id,
        'code', pc.code,
        'description_ar', pc.description_ar,
        'description_en', pc.description_en,
        'discount_percent', pc.discount_percent,
        'assigned_instructor_id', pc.assigned_instructor_id,
        'scope', pc.scope,
        'max_unique_students', pc.max_unique_students,
        'max_courses_per_student', pc.max_courses_per_student,
        'starts_at', pc.starts_at,
        'expires_at', pc.expires_at,
        'is_active', pc.is_active,
        'created_at', pc.created_at,
        'updated_at', pc.updated_at,
        'used_students_count', COALESCE(agg.used_students_count, 0),
        'remaining_students', GREATEST(0, pc.max_unique_students - COALESCE(agg.used_students_count, 0)),
        'total_redemptions', COALESCE(agg.total_redemptions, 0),
        'total_discount_amount', COALESCE(agg.total_discount_amount, 0)
      )
      ORDER BY pc.is_active DESC, pc.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.promo_codes pc
  LEFT JOIN (
    SELECT
      r.promo_code_id,
      COUNT(DISTINCT r.student_id) FILTER (WHERE r.status = 'applied')::integer AS used_students_count,
      COUNT(r.id) FILTER (WHERE r.status = 'applied')::integer AS total_redemptions,
      COALESCE(SUM(r.discount_amount) FILTER (WHERE r.status = 'applied'), 0)::numeric(12, 2) AS total_discount_amount
    FROM public.promo_code_redemptions r
    GROUP BY r.promo_code_id
  ) agg ON agg.promo_code_id = pc.id
  WHERE pc.assigned_instructor_id = v_uid;

  RETURN v_result;
END;
$$;

-- 4.5 Validate Promo Code (Authenticated Active User, Rate-Limited 15 / 5 min)
CREATE OR REPLACE FUNCTION public.rpc_validate_promo_code(
  p_code text,
  p_course_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_clean_code text := upper(btrim(COALESCE(p_code, '')));
  v_recent_attempts integer := 0;
  v_course record;
  v_pricing record;
  v_is_free boolean := false;
  v_original_price numeric(10, 2) := 0;
  v_currency text := 'EGP';
  v_promo public.promo_codes%ROWTYPE;
  v_student_courses_used integer := 0;
  v_used_students integer := 0;
  v_discount_amount numeric(10, 2) := 0;
  v_final_price numeric(10, 2) := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Your account is not active.';
  END IF;

  -- DB-level brute-force protection: max 15 validation checks per 5 minutes per user
  SELECT count(*)::integer INTO v_recent_attempts
  FROM public.promo_validation_attempts
  WHERE user_id = v_uid
    AND attempted_at > now() - interval '5 minutes';

  IF v_recent_attempts >= 15 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'rate_limited',
      'message_ar', 'تجاوزت الحد المسموح به لمحاولات التحقق من أكواد الخصم. يرجى المحاولة بعد 5 دقائق.',
      'message_en', 'Too many promo code validation attempts. Please try again in 5 minutes.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', NULL,
      'discount_amount', NULL,
      'final_price', NULL,
      'currency', NULL
    );
  END IF;

  INSERT INTO public.promo_validation_attempts (user_id) VALUES (v_uid);

  IF v_clean_code = '' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'empty_code',
      'message_ar', 'يرجى إدخال كود الخصم أولاً.',
      'message_en', 'Please enter a promo code.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', NULL,
      'discount_amount', NULL,
      'final_price', NULL,
      'currency', NULL
    );
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE id = p_course_id
    AND status = 'published'
    AND is_suspended = false;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'course_unavailable',
      'message_ar', 'هذه الدورة غير متاحة للالتحاق حالياً.',
      'message_en', 'This course is not currently available for enrollment.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', NULL,
      'discount_amount', NULL,
      'final_price', NULL,
      'currency', NULL
    );
  END IF;

  SELECT * INTO v_pricing
  FROM public.course_payment_settings
  WHERE course_id = p_course_id;

  v_is_free := COALESCE(v_pricing.is_free, false);
  v_original_price := CASE WHEN v_is_free THEN 0 ELSE COALESCE(v_pricing.price_amount, 1500) END;
  v_currency := COALESCE(v_pricing.currency, 'EGP');

  IF v_is_free OR v_original_price <= 0 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'course_is_free',
      'message_ar', 'لا يمكن تطبيق كود خصم على دورة مجانية.',
      'message_en', 'Promo codes cannot be applied to free courses.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.course_enrollments
    WHERE student_id = v_uid
      AND course_id = p_course_id
      AND is_suspended = false
  ) THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'already_enrolled',
      'message_ar', 'أنت ملتحق بهذه الدورة بالفعل.',
      'message_en', 'You are already enrolled in this course.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  SELECT * INTO v_promo
  FROM public.promo_codes
  WHERE upper(code) = v_clean_code;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'not_found',
      'message_ar', 'كود الخصم غير صحيح أو غير موجود.',
      'message_en', 'Invalid promo code.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF NOT v_promo.is_active THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'inactive',
      'message_ar', 'كود الخصم غير مفعّل حالياً.',
      'message_en', 'This promo code is currently inactive.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF now() < v_promo.starts_at THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'not_started',
      'message_ar', 'لم يبدأ سريان كود الخصم بعد.',
      'message_en', 'This promo code is not active yet.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF now() > v_promo.expires_at THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'expired',
      'message_ar', 'انتهت صلاحية كود الخصم.',
      'message_en', 'This promo code has expired.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF v_promo.scope = 'instructor_courses' THEN
    IF v_promo.assigned_instructor_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.course_instructors ci
      WHERE ci.course_id = p_course_id
        AND ci.instructor_id = v_promo.assigned_instructor_id
    ) THEN
      RETURN jsonb_build_object(
        'valid', false,
        'reason_code', 'scope_mismatch',
        'message_ar', 'كود الخصم مخصص لدورات مدرب محدد فقط ولا ينطبق على هذه الدورة.',
        'message_en', 'This promo code is only valid for the assigned instructor''s courses.',
        'promo_code_id', NULL,
        'code', NULL,
        'discount_percent', NULL,
        'original_price', v_original_price,
        'discount_amount', 0,
        'final_price', v_original_price,
        'currency', v_currency
      );
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.promo_code_redemptions r
    WHERE r.promo_code_id = v_promo.id
      AND r.student_id = v_uid
      AND r.course_id = p_course_id
      AND r.status = 'applied'
  ) THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'already_used_on_course',
      'message_ar', 'لقد استخدمت كود الخصم هذا بالفعل على هذه الدورة.',
      'message_en', 'You have already applied this promo code to this course.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  SELECT count(*)::integer INTO v_student_courses_used
  FROM public.promo_code_redemptions r
  WHERE r.promo_code_id = v_promo.id
    AND r.student_id = v_uid
    AND r.status = 'applied';

  IF v_student_courses_used >= v_promo.max_courses_per_student THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'student_course_limit_reached',
      'message_ar', 'لقد استنفدت الحد الأقصى لعدد الدورات المسموح بها لهذا الكود.',
      'message_en', 'You have reached the maximum number of courses allowed for this promo code.',
      'promo_code_id', NULL,
      'code', NULL,
      'discount_percent', NULL,
      'original_price', v_original_price,
      'discount_amount', 0,
      'final_price', v_original_price,
      'currency', v_currency
    );
  END IF;

  IF v_student_courses_used = 0 THEN
    SELECT count(DISTINCT r.student_id)::integer INTO v_used_students
    FROM public.promo_code_redemptions r
    WHERE r.promo_code_id = v_promo.id
      AND r.status = 'applied';

    IF v_used_students >= v_promo.max_unique_students THEN
      RETURN jsonb_build_object(
        'valid', false,
        'reason_code', 'max_students_reached',
        'message_ar', 'وصل كود الخصم للحد الأقصى من الطلاب المستفيدين.',
        'message_en', 'This promo code has reached its maximum number of unique students.',
        'promo_code_id', NULL,
        'code', NULL,
        'discount_percent', NULL,
        'original_price', v_original_price,
        'discount_amount', 0,
        'final_price', v_original_price,
        'currency', v_currency
      );
    END IF;
  END IF;

  v_discount_amount := ROUND((v_original_price * v_promo.discount_percent) / 100.0, 2);
  v_final_price := GREATEST(0, v_original_price - v_discount_amount);

  RETURN jsonb_build_object(
    'valid', true,
    'reason_code', 'ok',
    'message_ar', format('تم تطبيق كود الخصم بنجاح (خصم %s%%).', regexp_replace(to_char(v_promo.discount_percent, 'FM990.00'), '\.?0+$', '')),
    'message_en', format('Promo code applied successfully (%s%% off).', regexp_replace(to_char(v_promo.discount_percent, 'FM990.00'), '\.?0+$', '')),
    'promo_code_id', v_promo.id,
    'code', v_promo.code,
    'discount_percent', v_promo.discount_percent,
    'original_price', v_original_price,
    'discount_amount', v_discount_amount,
    'final_price', v_final_price,
    'currency', v_currency
  );
END;
$$;

-- 4.6 Update rpc_submit_enrollment_request (drop old 2-arg overload -> clean 3-arg signature)
DROP FUNCTION IF EXISTS public.rpc_submit_enrollment_request(uuid, text);

CREATE OR REPLACE FUNCTION public.rpc_submit_enrollment_request(
  p_course_id uuid,
  p_student_message text DEFAULT NULL,
  p_promo_code text DEFAULT NULL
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
  v_is_free boolean := false;
  v_original_price numeric(10, 2) := 0;
  v_final_price numeric(10, 2) := 0;
  v_currency text := 'EGP';
  v_payment_status text := 'unpaid';
  v_clean_promo text := upper(btrim(COALESCE(p_promo_code, '')));
  v_promo public.promo_codes%ROWTYPE;
  v_promo_id uuid := NULL;
  v_promo_snapshot text := NULL;
  v_original_price_snapshot numeric(10, 2) := NULL;
  v_discount_percent_snapshot numeric(5, 2) := NULL;
  v_discount_amount_snapshot numeric(10, 2) := NULL;
  v_student_courses_used integer := 0;
  v_used_students integer := 0;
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

  v_is_free := COALESCE(v_pricing.is_free, false);
  v_original_price := CASE WHEN v_is_free THEN 0 ELSE COALESCE(v_pricing.price_amount, 1500) END;
  v_currency := COALESCE(v_pricing.currency, 'EGP');
  v_final_price := v_original_price;
  v_payment_status := CASE WHEN v_is_free THEN 'not_required' ELSE 'unpaid' END;

  -- Atomic server-side promo code validation & row lock
  IF v_clean_promo <> '' THEN
    IF v_is_free OR v_original_price <= 0 THEN
      RAISE EXCEPTION 'لا يمكن تطبيق كود خصم على دورة مجانية. / Promo codes cannot be applied to free courses.'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_promo
    FROM public.promo_codes
    WHERE upper(code) = v_clean_promo
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'كود الخصم غير صحيح. / Invalid promo code.'
        USING ERRCODE = 'P0001';
    END IF;

    IF NOT v_promo.is_active THEN
      RAISE EXCEPTION 'كود الخصم غير مفعّل حالياً. / This promo code is currently inactive.'
        USING ERRCODE = 'P0001';
    END IF;

    IF now() < v_promo.starts_at THEN
      RAISE EXCEPTION 'لم يبدأ سريان كود الخصم بعد. / This promo code is not active yet.'
        USING ERRCODE = 'P0001';
    END IF;

    IF now() > v_promo.expires_at THEN
      RAISE EXCEPTION 'انتهت صلاحية كود الخصم. / This promo code has expired.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_promo.scope = 'instructor_courses' THEN
      IF v_promo.assigned_instructor_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.course_instructors ci
        WHERE ci.course_id = p_course_id
          AND ci.instructor_id = v_promo.assigned_instructor_id
      ) THEN
        RAISE EXCEPTION 'كود الخصم مخصص لدورات مدرب محدد فقط. / This promo code is only valid for the assigned instructor''s courses.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.promo_code_redemptions r
      WHERE r.promo_code_id = v_promo.id
        AND r.student_id = v_uid
        AND r.course_id = p_course_id
        AND r.status = 'applied'
    ) THEN
      RAISE EXCEPTION 'لقد استخدمت كود الخصم هذا بالفعل على هذه الدورة. / You have already applied this promo code to this course.'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*)::integer INTO v_student_courses_used
    FROM public.promo_code_redemptions r
    WHERE r.promo_code_id = v_promo.id
      AND r.student_id = v_uid
      AND r.status = 'applied';

    IF v_student_courses_used >= v_promo.max_courses_per_student THEN
      RAISE EXCEPTION 'لقد استنفدت الحد الأقصى لعدد الدورات المسموح بها لهذا الكود. / You have reached the maximum number of courses allowed for this promo code.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_student_courses_used = 0 THEN
      SELECT count(DISTINCT r.student_id)::integer INTO v_used_students
      FROM public.promo_code_redemptions r
      WHERE r.promo_code_id = v_promo.id
        AND r.status = 'applied';

      IF v_used_students >= v_promo.max_unique_students THEN
        RAISE EXCEPTION 'وصل كود الخصم للحد الأقصى من الطلاب المستفيدين. / This promo code has reached its maximum number of unique students.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    v_promo_id := v_promo.id;
    v_promo_snapshot := v_promo.code;
    v_original_price_snapshot := v_original_price;
    v_discount_percent_snapshot := v_promo.discount_percent;
    v_discount_amount_snapshot := ROUND((v_original_price * v_promo.discount_percent) / 100.0, 2);
    v_final_price := GREATEST(0, v_original_price - v_discount_amount_snapshot);

    IF v_final_price = 0 THEN
      v_payment_status := 'not_required';
    END IF;
  END IF;

  SELECT instructor_id INTO v_lead_id
  FROM public.course_instructors
  WHERE course_id = p_course_id AND role = 'lead'
  LIMIT 1;

  INSERT INTO public.enrollment_requests (
    student_id,
    course_id,
    lead_instructor_id,
    status,
    payment_status,
    price_snapshot,
    currency,
    is_free_snapshot,
    student_message,
    promo_code_id,
    promo_code_snapshot,
    original_price_snapshot,
    discount_percent_snapshot,
    discount_amount_snapshot
  )
  VALUES (
    v_uid,
    p_course_id,
    v_lead_id,
    'pending',
    v_payment_status,
    v_final_price,
    v_currency,
    v_is_free,
    NULLIF(trim(COALESCE(p_student_message, '')), ''),
    v_promo_id,
    v_promo_snapshot,
    v_original_price_snapshot,
    v_discount_percent_snapshot,
    v_discount_amount_snapshot
  )
  RETURNING id INTO v_req_id;

  IF v_promo_id IS NOT NULL THEN
    INSERT INTO public.promo_code_redemptions (
      promo_code_id,
      student_id,
      course_id,
      enrollment_request_id,
      original_price,
      discount_percent,
      discount_amount,
      final_price,
      currency,
      status
    )
    VALUES (
      v_promo_id,
      v_uid,
      p_course_id,
      v_req_id,
      v_original_price,
      v_discount_percent_snapshot,
      v_discount_amount_snapshot,
      v_final_price,
      v_currency,
      'applied'
    );
  END IF;

  INSERT INTO public.enrollment_audit_events (
    enrollment_request_id, event_type, actor_id, actor_role, new_status, reason
  )
  VALUES (
    v_req_id,
    'request_created',
    v_uid,
    'student',
    'pending',
    CASE
      WHEN v_promo_id IS NOT NULL THEN
        format(
          'Price snapshot: %s %s (promo %s: -%s%% / -%s %s from %s %s)',
          v_final_price,
          v_currency,
          v_promo_snapshot,
          regexp_replace(to_char(v_discount_percent_snapshot, 'FM990.00'), '\.?0+$', ''),
          v_discount_amount_snapshot,
          v_currency,
          v_original_price,
          v_currency
        )
      ELSE
        format('Price snapshot: %s %s', v_final_price, v_currency)
    END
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

-- 4.7 Update rpc_cancel_enrollment_request to release any applied promo redemption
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

  UPDATE public.promo_code_redemptions
  SET status = 'released',
      released_at = now()
  WHERE enrollment_request_id = p_request_id
    AND status = 'applied';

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

-- 4.8 Update rpc_reject_enrollment_request to release any applied promo redemption
CREATE OR REPLACE FUNCTION public.rpc_reject_enrollment_request(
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
  v_course record;
BEGIN
  SELECT * INTO v_req FROM public.enrollment_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.status NOT IN ('pending', 'awaiting_payment') THEN
    RAISE EXCEPTION 'Enrollment request cannot be rejected in its current state';
  END IF;

  IF NOT (private.is_assigned_instructor(v_req.course_id) OR private.is_super_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = v_req.course_id;

  UPDATE public.enrollment_requests
  SET status = 'rejected',
      review_note = NULLIF(trim(COALESCE(p_reason, '')), ''),
      updated_at = now()
  WHERE id = p_request_id;

  UPDATE public.promo_code_redemptions
  SET status = 'released',
      released_at = now()
  WHERE enrollment_request_id = p_request_id
    AND status = 'applied';

  INSERT INTO public.enrollment_audit_events (
    enrollment_request_id, event_type, actor_id, actor_role, previous_status, new_status, reason
  )
  VALUES (
    p_request_id,
    'instructor_rejected',
    v_uid,
    CASE WHEN private.is_super_admin() THEN 'admin' ELSE 'instructor' END,
    v_req.status,
    'rejected',
    p_reason
  );

  INSERT INTO public.notifications (user_id, kind, title_ar, title_en, body_ar, body_en, target_path)
  VALUES (
    v_req.student_id, 'update',
    'تحديث حول طلب الالتحاق', 'Enrollment Request Rejected',
    format('لم يُعتمد طلبك لدورة "%s".', v_course.title_ar),
    format('Your enrollment request for "%s" was not approved.', v_course.title_en),
    '/student/enrollment-requests'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Function Permissions: REVOKE PUBLIC & anon, GRANT authenticated ONLY
-- -----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.rpc_admin_upsert_promo_code(
  uuid, text, numeric, integer, integer, timestamptz, timestamptz, uuid, text, text, text, boolean
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.rpc_admin_toggle_promo_code(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_admin_get_promo_codes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_instructor_get_my_promo_codes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_validate_promo_code(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_submit_enrollment_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_cancel_enrollment_request(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_reject_enrollment_request(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_admin_upsert_promo_code(
  uuid, text, numeric, integer, integer, timestamptz, timestamptz, uuid, text, text, text, boolean
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.rpc_admin_toggle_promo_code(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_promo_codes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_instructor_get_my_promo_codes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_validate_promo_code(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_submit_enrollment_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_enrollment_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reject_enrollment_request(uuid, text) TO authenticated;
