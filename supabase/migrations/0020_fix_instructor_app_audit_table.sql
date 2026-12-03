-- Migration 0020: Log instructor application approvals/rejections to public.admin_audit_events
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

  INSERT INTO public.user_roles (user_id, role, granted_by)
  VALUES (v_app.user_id, 'instructor', v_admin_id)
  ON CONFLICT (user_id, role) DO NOTHING;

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

  UPDATE public.instructor_applications
  SET
    status = 'approved',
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
    'تمت الموافقة على طلبك كمحاضر!',
    'Your Instructor Application Was Approved!',
    'مرحبًا بك في فريق محاضري أكاديمية أثر. تم تحويل حسابك إلى محاضر ويمكنك الآن الدخول إلى بوابة المحاضر وإنشاء دوراتك.',
    'Welcome to the ATHAR ACADEMY instructor team. Your account has been upgraded to Instructor — you can now open the Instructor Portal and create courses.',
    '/instructor'
  );

  INSERT INTO public.admin_audit_events (
    actor_id, target_user_id, action_type, metadata
  )
  VALUES (
    v_admin_id,
    v_app.user_id,
    'instructor_application_approved',
    jsonb_build_object(
      'application_id', p_application_id,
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

  INSERT INTO public.admin_audit_events (
    actor_id, target_user_id, action_type, metadata
  )
  VALUES (
    v_admin_id,
    v_app.user_id,
    'instructor_application_rejected',
    jsonb_build_object(
      'application_id', p_application_id,
      'reason', v_clean_reason
    )
  );

  RETURN jsonb_build_object(
    'application_id', p_application_id,
    'status', 'rejected'
  );
END;
$$;
