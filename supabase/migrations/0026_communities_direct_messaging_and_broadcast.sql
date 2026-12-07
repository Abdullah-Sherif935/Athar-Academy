-- =============================================================================
-- ATHAR ACADEMY — Migration 0026
-- 1. Instructor-only Course Communities (`public.course_communities` + RLS + RPC).
-- 2. Direct Messaging trigger (`trg_on_message_inserted`) for unread counts,
--    conversation timestamps, and instant message notifications.
-- 3. Instructor Course Broadcast (`rpc_instructor_broadcast_course_message`)
--    that delivers course update announcements individually to every active
--    enrolled student's private 1-to-1 conversation + notification bell.
-- 4. Privacy-safe SECURITY DEFINER hub RPCs (`rpc_get_my_community_hub`,
--    `rpc_get_my_messaging_hub`, `rpc_get_my_announcements`) for live hydration.
-- =============================================================================

-- 1. Course Communities (created exclusively by course instructors / super admin)
CREATE TABLE IF NOT EXISTS public.course_communities (
  course_id UUID PRIMARY KEY REFERENCES public.courses(id) ON DELETE CASCADE,
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  description_ar TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_communities_active
  ON public.course_communities (course_id)
  WHERE is_active = true;

ALTER TABLE public.course_communities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS course_communities_select ON public.course_communities;
CREATE POLICY course_communities_select ON public.course_communities
  FOR SELECT
  USING (
    private.is_super_admin()
    OR private.is_assigned_instructor(course_id)
    OR (is_active = true AND private.is_active_student_in_course(course_id))
  );

DROP POLICY IF EXISTS course_communities_instructor_manage ON public.course_communities;
CREATE POLICY course_communities_instructor_manage ON public.course_communities
  FOR ALL
  USING (private.is_assigned_instructor(course_id) OR private.is_super_admin())
  WITH CHECK (private.is_assigned_instructor(course_id) OR private.is_super_admin());

-- Tighten community posts & comments INSERT so members can only post inside an
-- active community created by the course's instructor.
DROP POLICY IF EXISTS community_posts_insert_member ON public.course_community_posts;
CREATE POLICY community_posts_insert_member ON public.course_community_posts
  FOR INSERT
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
  );

DROP POLICY IF EXISTS community_comments_insert ON public.community_comments;
CREATE POLICY community_comments_insert ON public.community_comments
  FOR INSERT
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

-- Track broadcast delivery count on announcements
ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS recipients_count INTEGER NOT NULL DEFAULT 0 CHECK (recipients_count >= 0);

-- 2. RPC: Instructor creates (or updates) a community for an assigned course
CREATE OR REPLACE FUNCTION public.rpc_instructor_create_course_community(
  p_course_id UUID,
  p_title_ar TEXT,
  p_title_en TEXT DEFAULT '',
  p_description_ar TEXT DEFAULT '',
  p_description_en TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_course public.courses%ROWTYPE;
  v_existed BOOLEAN := false;
  v_title_ar TEXT;
  v_title_en TEXT;
  v_desc_ar TEXT;
  v_desc_en TEXT;
  v_student_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (private.is_assigned_instructor(p_course_id) OR private.is_super_admin()) THEN
    RAISE EXCEPTION 'Forbidden: only the assigned instructor can create or manage this course community.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  v_title_ar := COALESCE(NULLIF(BTRIM(p_title_ar), ''), 'مجتمع ' || v_course.title_ar);
  v_title_en := COALESCE(NULLIF(BTRIM(p_title_en), ''), NULLIF(BTRIM(p_title_ar), ''), v_course.title_en || ' Community');
  v_desc_ar := COALESCE(BTRIM(p_description_ar), '');
  v_desc_en := COALESCE(NULLIF(BTRIM(p_description_en), ''), v_desc_ar);

  SELECT EXISTS (
    SELECT 1 FROM public.course_communities WHERE course_id = p_course_id
  ) INTO v_existed;

  INSERT INTO public.course_communities (
    course_id, title_ar, title_en, description_ar, description_en, created_by, is_active, updated_at
  )
  VALUES (
    p_course_id, v_title_ar, v_title_en, v_desc_ar, v_desc_en, v_uid, true, now()
  )
  ON CONFLICT (course_id) DO UPDATE SET
    title_ar = EXCLUDED.title_ar,
    title_en = EXCLUDED.title_en,
    description_ar = EXCLUDED.description_ar,
    description_en = EXCLUDED.description_en,
    is_active = true,
    updated_at = now();

  -- Notify active enrolled students when a community is created for the first time
  IF NOT v_existed THEN
    FOR v_student_id IN
      SELECT ce.student_id
      FROM public.course_enrollments ce
      WHERE ce.course_id = p_course_id
        AND ce.is_suspended = false
    LOOP
      INSERT INTO public.notifications (
        user_id, kind, title_ar, title_en, body_ar, body_en, target_path
      )
      VALUES (
        v_student_id,
        'announcement',
        'تم إنشاء مجتمع الدورة',
        'Course Community Created',
        format('أنشأ المحاضر "%s" — يمكنك الآن المشاركة وطرح أسئلتك.', v_title_ar),
        format('Your instructor created "%s" — join discussions and ask questions now.', v_title_en),
        '/student/community/' || v_course.slug
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'course_id', p_course_id,
    'course_slug', v_course.slug,
    'title_ar', v_title_ar,
    'title_en', v_title_en,
    'description_ar', v_desc_ar,
    'description_en', v_desc_en,
    'created', (NOT v_existed)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_create_course_community(
  UUID, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- 3. Trigger on public.messages: update conversation timestamp, increment recipient
--    unread_count, and deliver an instant message notification.
CREATE OR REPLACE FUNCTION private.handle_message_inserted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv public.conversations%ROWTYPE;
  v_sender_ar TEXT;
  v_sender_en TEXT;
  v_recipient_id UUID;
  v_recipient_is_instructor BOOLEAN;
  v_preview TEXT;
BEGIN
  SELECT * INTO v_conv FROM public.conversations WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  UPDATE public.conversations
  SET updated_at = NEW.created_at
  WHERE id = NEW.conversation_id;

  SELECT
    COALESCE(full_name_ar, full_name_en, email, 'مستخدم'),
    COALESCE(full_name_en, full_name_ar, email, 'User')
  INTO v_sender_ar, v_sender_en
  FROM public.profiles
  WHERE id = NEW.sender_id;

  v_preview := left(BTRIM(COALESCE(NEW.content, '')), 140);

  FOR v_recipient_id IN
    SELECT cp.user_id
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = NEW.conversation_id
      AND cp.user_id <> NEW.sender_id
  LOOP
    UPDATE public.conversation_participants
    SET unread_count = unread_count + 1
    WHERE conversation_id = NEW.conversation_id
      AND user_id = v_recipient_id;

    SELECT EXISTS (
      SELECT 1 FROM public.course_instructors ci
      WHERE ci.course_id = v_conv.course_id
        AND ci.instructor_id = v_recipient_id
    ) INTO v_recipient_is_instructor;

    INSERT INTO public.notifications (
      user_id, kind, title_ar, title_en, body_ar, body_en, target_path
    )
    VALUES (
      v_recipient_id,
      'message',
      format('رسالة جديدة من %s', v_sender_ar),
      format('New message from %s', v_sender_en),
      v_preview,
      v_preview,
      CASE
        WHEN v_recipient_is_instructor THEN '/instructor/messages/' || NEW.conversation_id::text
        ELSE '/student/messages/' || NEW.conversation_id::text
      END
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_message_inserted ON public.messages;
CREATE TRIGGER trg_on_message_inserted
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_message_inserted();

-- 4. RPC: Instructor sends a bulk broadcast course update individually to every
--    active enrolled student's private 1-to-1 conversation (plus announcement record).
CREATE OR REPLACE FUNCTION public.rpc_instructor_broadcast_course_message(
  p_course_id UUID,
  p_title TEXT,
  p_body TEXT,
  p_post_to_community BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_course public.courses%ROWTYPE;
  v_title TEXT := BTRIM(COALESCE(p_title, ''));
  v_body TEXT := BTRIM(COALESCE(p_body, ''));
  v_student_id UUID;
  v_conv_id UUID;
  v_recipients INTEGER := 0;
  v_ann_id UUID;
  v_msg_text TEXT;
  v_has_community BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (private.is_assigned_instructor(p_course_id) OR private.is_super_admin()) THEN
    RAISE EXCEPTION 'Forbidden: only assigned instructors can broadcast updates to this course.';
  END IF;

  IF v_title = '' OR v_body = '' THEN
    RAISE EXCEPTION 'Title and message body are required.';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  v_msg_text := format('📢 %s' || E'\n\n' || '%s', v_title, v_body);

  -- Deliver individually to each active enrolled student's private 1-to-1 conversation
  FOR v_student_id IN
    SELECT DISTINCT ce.student_id
    FROM public.course_enrollments ce
    WHERE ce.course_id = p_course_id
      AND ce.is_suspended = false
      AND ce.student_id <> v_uid
  LOOP
    SELECT c.id INTO v_conv_id
    FROM public.conversations c
    JOIN public.conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = v_uid
    JOIN public.conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = v_student_id
    WHERE c.course_id = p_course_id
    LIMIT 1;

    IF v_conv_id IS NULL THEN
      INSERT INTO public.conversations (course_id)
      VALUES (p_course_id)
      RETURNING id INTO v_conv_id;

      INSERT INTO public.conversation_participants (conversation_id, user_id)
      VALUES (v_conv_id, v_uid), (v_conv_id, v_student_id)
      ON CONFLICT DO NOTHING;
    END IF;

    -- Fires trg_on_message_inserted automatically -> increments student unread_count + sends notification
    INSERT INTO public.messages (conversation_id, sender_id, content)
    VALUES (v_conv_id, v_uid, v_msg_text);

    v_recipients := v_recipients + 1;
  END LOOP;

  -- Record published announcement in history with exact delivery count
  INSERT INTO public.announcements (
    course_id, author_id, title, body, status, published_at, recipients_count
  )
  VALUES (
    p_course_id, v_uid, v_title, v_body, 'published', now(), v_recipients
  )
  RETURNING id INTO v_ann_id;

  -- Optionally mirror as a pinned community announcement if community exists
  IF p_post_to_community THEN
    SELECT EXISTS (
      SELECT 1 FROM public.course_communities
      WHERE course_id = p_course_id AND is_active = true
    ) INTO v_has_community;

    IF v_has_community THEN
      INSERT INTO public.course_community_posts (
        course_id, author_id, title, content, is_announcement, is_pinned
      )
      VALUES (
        p_course_id, v_uid, v_title, v_body, true, true
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'announcement_id', v_ann_id,
    'course_id', p_course_id,
    'recipients_count', v_recipients,
    'posted_to_community', (p_post_to_community AND v_has_community)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_instructor_broadcast_course_message(
  UUID, TEXT, TEXT, BOOLEAN
) TO authenticated;

-- 5. RPC: Privacy-safe Community Hub hydration (communities + posts + replies)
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
  IF v_uid IS NULL THEN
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
      p.id,
      p.course_id,
      dc.slug AS course_slug,
      dc.is_staff,
      p.author_id,
      COALESCE(pr.full_name_ar, pr.full_name_en, 'عضو') AS author_name_ar,
      COALESCE(pr.full_name_en, pr.full_name_ar, 'Member') AS author_name_en,
      COALESCE(pr.initials, 'AT') AS author_initials,
      CASE
        WHEN EXISTS (SELECT 1 FROM public.course_instructors ci WHERE ci.course_id = p.course_id AND ci.instructor_id = p.author_id)
          THEN 'instructor'
        ELSE 'student'
      END AS author_role,
      p.title,
      p.content,
      p.is_pinned,
      p.is_announcement,
      p.is_hidden,
      p.is_reported,
      p.likes_count,
      p.created_at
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

GRANT EXECUTE ON FUNCTION public.rpc_get_my_community_hub() TO authenticated;

-- 6. RPC: Privacy-safe Direct Messaging Hub hydration (conversations + messages + contacts)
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
  IF v_uid IS NULL THEN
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

  -- Available direct messaging contacts:
  -- (a) Instructors of courses where caller is an active enrolled student
  -- (b) Active enrolled students of courses where caller is an assigned instructor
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
        cr.id AS course_id,
        cr.slug AS course_slug,
        cr.title_ar AS course_title_ar,
        cr.title_en AS course_title_en,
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
        cr.id AS course_id,
        cr.slug AS course_slug,
        cr.title_ar AS course_title_ar,
        cr.title_en AS course_title_en,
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

GRANT EXECUTE ON FUNCTION public.rpc_get_my_messaging_hub() TO authenticated;

-- 7. RPC: Instructor Announcements / Broadcast History
CREATE OR REPLACE FUNCTION public.rpc_get_my_announcements()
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
      'id', a.id,
      'course_id', a.course_id,
      'course_slug', cr.slug,
      'title', a.title,
      'body', a.body,
      'status', a.status,
      'recipients_count', a.recipients_count,
      'created_at', a.created_at,
      'published_at', a.published_at
    ) ORDER BY a.created_at DESC
  ), '[]'::jsonb)
  INTO v_out
  FROM public.announcements a
  JOIN public.courses cr ON cr.id = a.course_id
  WHERE private.is_super_admin()
     OR private.is_assigned_instructor(a.course_id)
     OR (a.status = 'published' AND private.is_active_student_in_course(a.course_id));

  RETURN v_out;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_get_my_announcements() TO authenticated;
