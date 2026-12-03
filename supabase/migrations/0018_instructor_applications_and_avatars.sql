-- ============================================================================
-- Migration 0018: Instructor Self-Application Workflow & Profile Avatars Bucket
-- - Adds public `avatars` storage bucket with per-user folder RLS
-- - Adds `public.instructor_applications` table with strict RLS
-- - Adds SECURITY DEFINER RPCs:
--     1. rpc_submit_instructor_application
--     2. rpc_approve_instructor_application (upgrades student -> instructor)
--     3. rpc_reject_instructor_application
-- ============================================================================

-- 1. Public Avatars Storage Bucket (1:1 profile photos, max 5 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "avatars_public_select" ON storage.objects;
CREATE POLICY "avatars_public_select"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_owner_insert" ON storage.objects;
CREATE POLICY "avatars_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR private.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
CREATE POLICY "avatars_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR private.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
CREATE POLICY "avatars_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR private.is_super_admin()
    )
  );

-- 2. Instructor Applications Table
CREATE TABLE IF NOT EXISTS public.instructor_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name_ar text NOT NULL,
  full_name_en text NOT NULL,
  title_ar text NOT NULL,
  title_en text NOT NULL,
  bio_ar text NOT NULL DEFAULT '',
  bio_en text NOT NULL DEFAULT '',
  avatar_url text,
  expertise jsonb NOT NULL DEFAULT '[]'::jsonb,
  linkedin_url text,
  website_url text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instructor_applications_user_id
  ON public.instructor_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_instructor_applications_status
  ON public.instructor_applications(status, created_at DESC);

-- Guarantee at most ONE pending application per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_instructor_applications_single_pending
  ON public.instructor_applications(user_id)
  WHERE status = 'pending';

ALTER TABLE public.instructor_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "instructor_applications_select_own_or_admin" ON public.instructor_applications;
CREATE POLICY "instructor_applications_select_own_or_admin"
  ON public.instructor_applications FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.is_super_admin()
  );

DROP POLICY IF EXISTS "instructor_applications_insert_own" ON public.instructor_applications;
CREATE POLICY "instructor_applications_insert_own"
  ON public.instructor_applications FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND status = 'pending'
  );

DROP POLICY IF EXISTS "instructor_applications_admin_manage" ON public.instructor_applications;
CREATE POLICY "instructor_applications_admin_manage"
  ON public.instructor_applications FOR ALL
  TO authenticated
  USING (private.is_super_admin())
  WITH CHECK (private.is_super_admin());

-- 3. RPC: Submit Instructor Application (authenticated student -> pending review)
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
  v_uid UUID := auth.uid();
  v_app_id UUID;
  v_clean_ar TEXT := BTRIM(COALESCE(p_full_name_ar, ''));
  v_clean_en TEXT := BTRIM(COALESCE(p_full_name_en, ''));
  v_initials TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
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

  -- Save avatar and updated name on profile right away
  UPDATE public.profiles
  SET
    full_name_ar = v_clean_ar,
    full_name_en = v_clean_en,
    initials = v_initials,
    avatar_url = COALESCE(NULLIF(BTRIM(COALESCE(p_avatar_url, '')), ''), avatar_url),
    updated_at = now()
  WHERE id = v_uid;

  INSERT INTO public.instructor_applications (
    user_id,
    full_name_ar,
    full_name_en,
    title_ar,
    title_en,
    bio_ar,
    bio_en,
    avatar_url,
    expertise,
    linkedin_url,
    website_url,
    status
  )
  VALUES (
    v_uid,
    v_clean_ar,
    v_clean_en,
    BTRIM(p_title_ar),
    BTRIM(p_title_en),
    BTRIM(COALESCE(p_bio_ar, '')),
    BTRIM(COALESCE(p_bio_en, '')),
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

-- 4. RPC: Super Admin Approves Application -> Immediately Upgrades Student to Instructor
CREATE OR REPLACE FUNCTION public.rpc_approve_instructor_application(
  p_application_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_app public.instructor_applications%ROWTYPE;
  v_slug TEXT;
  v_initials TEXT;
  v_social JSONB;
BEGIN
  IF v_admin_id IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required.';
  END IF;

  SELECT * INTO v_app
  FROM public.instructor_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Instructor application not found.';
  END IF;

  IF v_app.status <> 'pending' THEN
    RAISE EXCEPTION 'Application has already been processed (status: %).', v_app.status;
  END IF;

  v_initials := upper(substr(regexp_replace(v_app.full_name_en, '\s+', '', 'g'), 1, 2));
  IF v_initials = '' THEN v_initials := 'IN'; END IF;

  -- Generate a unique URL-safe instructor slug
  v_slug := lower(regexp_replace(v_app.full_name_en, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF v_slug = '' THEN v_slug := 'instructor'; END IF;
  v_slug := v_slug || '-' || substr(replace(v_app.user_id::text, '-', ''), 1, 6);

  v_social := jsonb_strip_nulls(
    jsonb_build_object(
      'linkedin', v_app.linkedin_url,
      'website', v_app.website_url
    )
  );

  -- 1) Update profile
  UPDATE public.profiles
  SET
    full_name_ar = v_app.full_name_ar,
    full_name_en = v_app.full_name_en,
    initials = v_initials,
    avatar_url = COALESCE(v_app.avatar_url, avatar_url),
    bio_ar = v_app.bio_ar,
    bio_en = v_app.bio_en,
    account_status = 'active',
    updated_at = now()
  WHERE id = v_app.user_id;

  -- 2) Grant instructor role immediately
  INSERT INTO public.user_roles (user_id, role, granted_by)
  VALUES (v_app.user_id, 'instructor', v_admin_id)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- 3) Create or update instructor_profiles row
  INSERT INTO public.instructor_profiles (
    user_id,
    slug,
    title_ar,
    title_en,
    short_bio_ar,
    short_bio_en,
    biography_ar,
    biography_en,
    expertise,
    social_links,
    accent
  )
  VALUES (
    v_app.user_id,
    v_slug,
    v_app.title_ar,
    v_app.title_en,
    left(v_app.bio_ar, 180),
    left(v_app.bio_en, 180),
    v_app.bio_ar,
    v_app.bio_en,
    COALESCE(v_app.expertise, '[]'::jsonb),
    COALESCE(v_social, '{}'::jsonb),
    'teal'
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    title_ar = EXCLUDED.title_ar,
    title_en = EXCLUDED.title_en,
    short_bio_ar = EXCLUDED.short_bio_ar,
    short_bio_en = EXCLUDED.short_bio_en,
    biography_ar = EXCLUDED.biography_ar,
    biography_en = EXCLUDED.biography_en,
    expertise = EXCLUDED.expertise,
    social_links = EXCLUDED.social_links,
    updated_at = now();

  -- 4) Mark application approved
  UPDATE public.instructor_applications
  SET
    status = 'approved',
    reviewed_by = v_admin_id,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_application_id;

  -- 5) Notify applicant
  INSERT INTO public.notifications (
    user_id, kind, title_ar, title_en, body_ar, body_en, target_path
  )
  VALUES (
    v_app.user_id,
    'system',
    'تمت الموافقة على طلبك كمحاضر!',
    'Your Instructor Application Was Approved!',
    'مرحبًا بك في فريق محاضري أكاديمية أثر. تم تحويل حسابك إلى محاضر ويمكنك الآن الدخول إلى بوابة المحاضر وإنشاء دوراتك.',
    'Welcome to the ATHAR ACADEMY instructor team. Your account has been upgraded to Instructor — you can now open the Instructor Portal and create courses.',
    '/instructor'
  );

  -- 6) Audit log
  INSERT INTO public.audit_logs (
    actor_id, action, target_table, target_id, details
  )
  VALUES (
    v_admin_id,
    'instructor_application_approved',
    'instructor_applications',
    p_application_id::text,
    jsonb_build_object(
      'applicant_user_id', v_app.user_id,
      'instructor_slug', v_slug,
      'full_name_en', v_app.full_name_en
    )
  );

  RETURN jsonb_build_object(
    'application_id', p_application_id,
    'user_id', v_app.user_id,
    'slug', v_slug,
    'status', 'approved'
  );
END;
$$;

-- 5. RPC: Super Admin Rejects Application
CREATE OR REPLACE FUNCTION public.rpc_reject_instructor_application(
  p_application_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_app public.instructor_applications%ROWTYPE;
  v_clean_reason TEXT := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
BEGIN
  IF v_admin_id IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required.';
  END IF;

  SELECT * INTO v_app
  FROM public.instructor_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Instructor application not found.';
  END IF;

  IF v_app.status <> 'pending' THEN
    RAISE EXCEPTION 'Application has already been processed (status: %).', v_app.status;
  END IF;

  UPDATE public.instructor_applications
  SET
    status = 'rejected',
    rejection_reason = v_clean_reason,
    reviewed_by = v_admin_id,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_application_id;

  INSERT INTO public.notifications (
    user_id, kind, title_ar, title_en, body_ar, body_en, target_path
  )
  VALUES (
    v_app.user_id,
    'system',
    'تحديث بشأن طلب الانضمام كمحاضر',
    'Update on Your Instructor Application',
    COALESCE(
      'لم تتم الموافقة على طلبك حاليًا. السبب: ' || v_clean_reason,
      'لم تتم الموافقة على طلبك للانضمام كمحاضر حاليًا. يمكنك تحديث بياناتك وإعادة التقديم.'
    ),
    COALESCE(
      'Your instructor application was not approved at this time. Reason: ' || v_clean_reason,
      'Your instructor application was not approved at this time. You may update your details and reapply.'
    ),
    '/student/become-instructor'
  );

  INSERT INTO public.audit_logs (
    actor_id, action, target_table, target_id, details
  )
  VALUES (
    v_admin_id,
    'instructor_application_rejected',
    'instructor_applications',
    p_application_id::text,
    jsonb_build_object(
      'applicant_user_id', v_app.user_id,
      'reason', v_clean_reason
    )
  );

  RETURN jsonb_build_object(
    'application_id', p_application_id,
    'status', 'rejected'
  );
END;
$$;

-- Restrict direct anon execution on SECURITY DEFINER RPCs
REVOKE ALL ON FUNCTION public.rpc_submit_instructor_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_submit_instructor_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_approve_instructor_application(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_approve_instructor_application(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_reject_instructor_application(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reject_instructor_application(UUID, TEXT) TO authenticated;
