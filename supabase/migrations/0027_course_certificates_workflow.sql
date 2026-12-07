-- =============================================================================
-- ATHAR ACADEMY — Migration 0027
-- Complete Course Certificates Workflow:
-- 1. Student finishes 100% of course -> requests certificate (auto-populated
--    with student name, course title, exact hours from duration_seconds,
--    completion date, lead instructor name/title, and unique certificate code).
-- 2. Course instructor receives notification -> reviews live certificate,
--    can customize/edit any field (name, title, hours, date, note), and
--    approves & issues (or rejects) the certificate.
-- 3. Student receives notification and downloads the approved certificate as PDF.
-- =============================================================================

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved'
    CHECK (status IN ('pending_approval', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS student_name_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS student_name_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS course_title_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS course_title_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS course_hours NUMERIC(6,1) NOT NULL DEFAULT 1.0 CHECK (course_hours >= 0),
  ADD COLUMN IF NOT EXISTS completion_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS instructor_name_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS instructor_name_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS instructor_title_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS instructor_title_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_note_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_note_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Ensure at most one certificate record per (student_id, course_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_student_course_unique
  ON public.certificates (student_id, course_id);

CREATE INDEX IF NOT EXISTS idx_certificates_course_status
  ON public.certificates (course_id, status);

-- Allow assigned instructors to manage certificates for their own courses
DROP POLICY IF EXISTS certificates_instructor_manage ON public.certificates;
CREATE POLICY certificates_instructor_manage ON public.certificates
  FOR ALL
  USING (private.is_assigned_instructor(course_id))
  WITH CHECK (private.is_assigned_instructor(course_id));

-- -----------------------------------------------------------------------------
-- RPC 1: Student requests a certificate after reaching 100% course completion.
-- Auto-populates all certificate fields from DB and notifies course instructor(s).
-- -----------------------------------------------------------------------------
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT private.is_active_student_in_course(p_course_id) THEN
    RAISE EXCEPTION 'يجب أن تكون مشتركًا بشكل نشط في هذه الدورة لطلب الشهادة.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  -- Enforce 100% completion server-side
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

  -- Compute exact course hours from published lessons' duration_seconds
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

  -- Exact date when student finished the last lesson
  SELECT COALESCE(MAX(lp.completed_at)::date, CURRENT_DATE)
  INTO v_completion_date
  FROM public.lesson_progress lp
  WHERE lp.student_id = v_uid
    AND lp.course_id = p_course_id
    AND lp.is_completed = true;

  -- Lead instructor info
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
    student_id,
    course_id,
    certificate_code,
    status,
    student_name_ar,
    student_name_en,
    course_title_ar,
    course_title_en,
    course_hours,
    completion_date,
    instructor_name_ar,
    instructor_name_en,
    instructor_title_ar,
    instructor_title_en,
    rejection_reason,
    requested_at,
    updated_at
  )
  VALUES (
    v_uid,
    p_course_id,
    v_cert_code,
    'pending_approval',
    v_student_name_ar,
    v_student_name_en,
    v_course.title_ar,
    v_course.title_en,
    v_course_hours,
    v_completion_date,
    v_inst_name_ar,
    v_inst_name_en,
    v_inst_title_ar,
    v_inst_title_en,
    NULL,
    now(),
    now()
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

  -- Notify ONLY the assigned instructor(s) of this course (never Super Admin)
  FOR v_inst_id IN
    SELECT DISTINCT ci.instructor_id
    FROM public.course_instructors ci
    WHERE ci.course_id = p_course_id
  LOOP
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_inst_id,
      'update',
      'طلب اعتماد شهادة جديد',
      'New Certificate Approval Request',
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

GRANT EXECUTE ON FUNCTION public.rpc_student_request_certificate(
  UUID, TEXT, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC 2: Instructor reviews, optionally edits any certificate field, and
-- approves / updates / rejects the certificate.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_instructor_review_certificate(
  p_certificate_id UUID,
  p_action TEXT,
  p_student_name_ar TEXT DEFAULT NULL,
  p_student_name_en TEXT DEFAULT NULL,
  p_course_title_ar TEXT DEFAULT NULL,
  p_course_title_en TEXT DEFAULT NULL,
  p_course_hours NUMERIC DEFAULT NULL,
  p_completion_date DATE DEFAULT NULL,
  p_instructor_name_ar TEXT DEFAULT NULL,
  p_instructor_name_en TEXT DEFAULT NULL,
  p_custom_note_ar TEXT DEFAULT NULL,
  p_custom_note_en TEXT DEFAULT NULL,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_cert public.certificates%ROWTYPE;
  v_next_status TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_cert FROM public.certificates WHERE id = p_certificate_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Certificate not found.';
  END IF;

  IF NOT (private.is_assigned_instructor(v_cert.course_id) OR private.is_super_admin()) THEN
    RAISE EXCEPTION 'Forbidden: only the assigned course instructor can review or edit this certificate.';
  END IF;

  IF p_action NOT IN ('approve', 'update', 'reject') THEN
    RAISE EXCEPTION 'Invalid action: must be approve, update, or reject.';
  END IF;

  v_next_status := CASE
    WHEN p_action = 'approve' THEN 'approved'
    WHEN p_action = 'reject' THEN 'rejected'
    ELSE v_cert.status
  END;

  UPDATE public.certificates
  SET
    status = v_next_status,
    student_name_ar = COALESCE(NULLIF(BTRIM(p_student_name_ar), ''), student_name_ar),
    student_name_en = COALESCE(NULLIF(BTRIM(p_student_name_en), ''), student_name_en),
    course_title_ar = COALESCE(NULLIF(BTRIM(p_course_title_ar), ''), course_title_ar),
    course_title_en = COALESCE(NULLIF(BTRIM(p_course_title_en), ''), course_title_en),
    course_hours = CASE WHEN p_course_hours IS NOT NULL AND p_course_hours >= 0 THEN ROUND(p_course_hours::numeric, 1) ELSE course_hours END,
    completion_date = COALESCE(p_completion_date, completion_date),
    instructor_name_ar = COALESCE(NULLIF(BTRIM(p_instructor_name_ar), ''), instructor_name_ar),
    instructor_name_en = COALESCE(NULLIF(BTRIM(p_instructor_name_en), ''), instructor_name_en),
    custom_note_ar = COALESCE(p_custom_note_ar, custom_note_ar),
    custom_note_en = COALESCE(p_custom_note_en, custom_note_en),
    rejection_reason = CASE
      WHEN p_action = 'reject' THEN NULLIF(BTRIM(COALESCE(p_rejection_reason, '')), '')
      WHEN p_action = 'approve' THEN NULL
      ELSE rejection_reason
    END,
    issued_at = CASE WHEN p_action = 'approve' THEN now() ELSE issued_at END,
    reviewed_by = v_uid,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_certificate_id
  RETURNING * INTO v_cert;

  -- Notify the student on approval or rejection
  IF p_action = 'approve' THEN
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_cert.student_id,
      'update',
      'تم اعتماد وإصدار شهادتك 🎉',
      'Your Certificate Has Been Approved 🎉',
      format('اعتمد المحاضر شهادتك لدورة "%s" — يمكنك الآن معاينتها وتحميلها كملف PDF.', v_cert.course_title_ar),
      format('Your instructor approved your certificate for "%s" — preview and download it as PDF now.', v_cert.course_title_en),
      '/student/certificates'
    );
  ELSIF p_action = 'reject' THEN
    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_cert.student_id,
      'update',
      'تحديث على طلب الشهادة',
      'Certificate Request Update',
      format('تمت مراجعة طلب شهادتك لدورة "%s". %s', v_cert.course_title_ar, COALESCE(v_cert.rejection_reason, 'يرجى مراجعة التفاصيل وإعادة الطلب.')),
      format('Your certificate request for "%s" was reviewed. %s', v_cert.course_title_en, COALESCE(v_cert.rejection_reason, 'Please review and resubmit.')),
      '/student/certificates'
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_cert.id,
    'status', v_cert.status,
    'certificate_code', v_cert.certificate_code,
    'course_hours', v_cert.course_hours,
    'completion_date', v_cert.completion_date
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_review_certificate(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC 3: Fetch all certificates authorized for the caller (student / instructor / admin)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_my_certificates()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_out JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', cert.id,
      'student_id', cert.student_id,
      'student_email', COALESCE(st.email, ''),
      'course_id', cert.course_id,
      'course_slug', cr.slug,
      'certificate_code', cert.certificate_code,
      'status', cert.status,
      'student_name_ar', COALESCE(NULLIF(cert.student_name_ar, ''), st.full_name_ar, st.full_name_en, 'طالب'),
      'student_name_en', COALESCE(NULLIF(cert.student_name_en, ''), st.full_name_en, st.full_name_ar, 'Student'),
      'course_title_ar', COALESCE(NULLIF(cert.course_title_ar, ''), cr.title_ar),
      'course_title_en', COALESCE(NULLIF(cert.course_title_en, ''), cr.title_en),
      'course_hours', cert.course_hours,
      'completion_date', cert.completion_date,
      'instructor_name_ar', COALESCE(NULLIF(cert.instructor_name_ar, ''), 'فريق أكاديمية أثر'),
      'instructor_name_en', COALESCE(NULLIF(cert.instructor_name_en, ''), 'ATHAR ACADEMY Faculty'),
      'instructor_title_ar', COALESCE(NULLIF(cert.instructor_title_ar, ''), 'محاضر الدورة'),
      'instructor_title_en', COALESCE(NULLIF(cert.instructor_title_en, ''), 'Course Instructor'),
      'custom_note_ar', COALESCE(cert.custom_note_ar, ''),
      'custom_note_en', COALESCE(cert.custom_note_en, ''),
      'rejection_reason', cert.rejection_reason,
      'requested_at', cert.requested_at,
      'issued_at', cert.issued_at,
      'reviewed_at', cert.reviewed_at
    ) ORDER BY
      (CASE WHEN cert.status = 'pending_approval' THEN 0 ELSE 1 END),
      cert.updated_at DESC
  ), '[]'::jsonb)
  INTO v_out
  FROM public.certificates cert
  JOIN public.courses cr ON cr.id = cert.course_id
  LEFT JOIN public.profiles st ON st.id = cert.student_id
  WHERE cert.student_id = v_uid
     OR private.is_assigned_instructor(cert.course_id)
     OR private.is_super_admin();

  RETURN v_out;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_get_my_certificates() TO authenticated;
