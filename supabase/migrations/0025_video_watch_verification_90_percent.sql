-- =============================================================================
-- ATHAR ACADEMY — Migration 0025
-- Anti-skip Video Watch Verification (90% minimum threshold)
-- 1. Add `watched_seconds`, `watched_ranges`, and `watch_percent` to
--    `public.lesson_progress` (backfilling existing completed rows to 100%).
-- 2. Add `private.merge_watched_ranges(...)` to deterministically merge unique
--    watched intervals `[start, end]` without double-counting rewatched seconds.
-- 3. Upgrade `public.rpc_upsert_lesson_progress` (dropping 5-arg legacy
--    signature to prevent PGRST203) to track unique watched intervals and
--    enforce >= 90% watched before allowing `is_completed = true` on video
--    lessons.
-- 4. Add a `BEFORE INSERT OR UPDATE` guard trigger on `public.lesson_progress`
--    so even direct table mutations cannot bypass the 90% watch rule.
-- =============================================================================

ALTER TABLE public.lesson_progress
  ADD COLUMN IF NOT EXISTS watched_seconds INTEGER NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
  ADD COLUMN IF NOT EXISTS watched_ranges JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS watch_percent INTEGER NOT NULL DEFAULT 0 CHECK (watch_percent >= 0 AND watch_percent <= 100);

-- Preserve any historically completed lessons prior to this migration
UPDATE public.lesson_progress lp
SET
  watched_seconds = GREATEST(
    lp.watched_seconds,
    COALESCE(NULLIF(l.duration_seconds, 0), GREATEST(1, COALESCE(l.duration_minutes, 15)) * 60)
  ),
  watch_percent = 100
FROM public.lessons l
WHERE l.id = lp.lesson_id
  AND lp.is_completed = true
  AND lp.watch_percent < 90;

-- Helper: merge existing + incoming [start, end] integer intervals and return
-- { merged_ranges: jsonb, total_seconds: integer }
CREATE OR REPLACE FUNCTION private.merge_watched_ranges(
  p_existing JSONB,
  p_incoming JSONB,
  p_max_seconds INTEGER
)
RETURNS TABLE(merged_ranges JSONB, total_seconds INTEGER)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_max INTEGER := GREATEST(1, COALESCE(p_max_seconds, 1));
  v_rec RECORD;
  v_cur_start INTEGER := NULL;
  v_cur_end INTEGER := NULL;
  v_out JSONB := '[]'::jsonb;
  v_sum INTEGER := 0;
BEGIN
  FOR v_rec IN
    WITH raw_items AS (
      SELECT elem
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(COALESCE(p_existing, '[]'::jsonb)) = 'array'
             THEN COALESCE(p_existing, '[]'::jsonb) ELSE '[]'::jsonb END
      ) AS elem
      UNION ALL
      SELECT elem
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(COALESCE(p_incoming, '[]'::jsonb)) = 'array'
             THEN COALESCE(p_incoming, '[]'::jsonb) ELSE '[]'::jsonb END
      ) AS elem
    ),
    parsed AS (
      SELECT
        GREATEST(0, LEAST(v_max, floor((elem->>0)::numeric)::integer)) AS s,
        GREATEST(0, LEAST(v_max, ceil((elem->>1)::numeric)::integer)) AS e
      FROM raw_items
      WHERE jsonb_typeof(elem) = 'array'
        AND jsonb_array_length(elem) >= 2
        AND (elem->>0) ~ '^[0-9]+(\.[0-9]+)?$'
        AND (elem->>1) ~ '^[0-9]+(\.[0-9]+)?$'
    )
    SELECT s, e
    FROM parsed
    WHERE e > s
    ORDER BY s ASC, e ASC
  LOOP
    IF v_cur_start IS NULL THEN
      v_cur_start := v_rec.s;
      v_cur_end := v_rec.e;
    ELSIF v_rec.s <= v_cur_end + 1 THEN
      v_cur_end := GREATEST(v_cur_end, v_rec.e);
    ELSE
      v_out := v_out || jsonb_build_array(jsonb_build_array(v_cur_start, v_cur_end));
      v_sum := v_sum + (v_cur_end - v_cur_start);
      v_cur_start := v_rec.s;
      v_cur_end := v_rec.e;
    END IF;
  END LOOP;

  IF v_cur_start IS NOT NULL THEN
    v_out := v_out || jsonb_build_array(jsonb_build_array(v_cur_start, v_cur_end));
    v_sum := v_sum + (v_cur_end - v_cur_start);
  END IF;

  RETURN QUERY SELECT v_out, LEAST(v_max, v_sum);
END;
$$;

-- Trigger guard so direct REST updates to lesson_progress cannot bypass 90% watch requirement
CREATE OR REPLACE FUNCTION private.guard_lesson_completion_watch_threshold()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson public.lessons%ROWTYPE;
  v_requires_video BOOLEAN := false;
BEGIN
  -- Allow Super Admin override if ever needed
  IF private.is_super_admin() THEN
    RETURN NEW;
  END IF;

  -- Only enforce when transitioning to completed = true
  IF NEW.is_completed IS TRUE AND (TG_OP = 'INSERT' OR COALESCE(OLD.is_completed, false) = false) THEN
    SELECT * INTO v_lesson FROM public.lessons WHERE id = NEW.lesson_id;
    IF FOUND THEN
      v_requires_video := (
        COALESCE(v_lesson.lesson_type, 'video') <> 'reading'
        AND COALESCE(v_lesson.is_video_hidden_by_admin, false) = false
        AND (
          NULLIF(BTRIM(COALESCE(v_lesson.video_ref, '')), '') IS NOT NULL
          OR NULLIF(BTRIM(COALESCE(v_lesson.video_source_id, '')), '') IS NOT NULL
          OR NULLIF(BTRIM(COALESCE(v_lesson.video_url, '')), '') IS NOT NULL
        )
      );

      IF v_requires_video AND COALESCE(NEW.watch_percent, 0) < 90 THEN
        RAISE EXCEPTION 'يجب مشاهدة 90%% على الأقل من فيديو الدرس قبل إتمامه (تمت مشاهدة %s%% فقط).',
          COALESCE(NEW.watch_percent, 0)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_lesson_completion_watch_threshold ON public.lesson_progress;
CREATE TRIGGER trg_guard_lesson_completion_watch_threshold
  BEFORE INSERT OR UPDATE ON public.lesson_progress
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_lesson_completion_watch_threshold();

-- Drop legacy 5-parameter signature to avoid PGRST203 overload ambiguity
DROP FUNCTION IF EXISTS public.rpc_upsert_lesson_progress(uuid, uuid, boolean, integer, text);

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
  v_next_watched_seconds integer := 0;
  v_next_watch_percent integer := 0;
  v_next_completed boolean := false;
  v_pct integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_student_in_course(p_course_id) THEN
    RAISE EXCEPTION 'Active course enrollment required';
  END IF;

  SELECT * INTO v_lesson
  FROM public.lessons
  WHERE id = p_lesson_id AND course_id = p_course_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lesson not found in this course';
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
  WHERE student_id = v_uid AND lesson_id = p_lesson_id;
  v_has_existing := FOUND;

  SELECT m.merged_ranges, m.total_seconds
  INTO v_merged_ranges, v_merged_seconds
  FROM private.merge_watched_ranges(
    CASE WHEN v_has_existing THEN v_existing.watched_ranges ELSE '[]'::jsonb END,
    p_watched_ranges,
    v_total_seconds
  ) AS m;

  v_next_watched_seconds := LEAST(
    v_total_seconds,
    GREATEST(
      CASE WHEN v_has_existing THEN COALESCE(v_existing.watched_seconds, 0) ELSE 0 END,
      COALESCE(v_merged_seconds, 0),
      CASE
        WHEN p_watched_ranges IS NULL AND p_watched_seconds IS NOT NULL
        THEN GREATEST(0, p_watched_seconds)
        ELSE 0
      END
    )
  );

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
    v_merged_ranges,
    v_next_watch_percent,
    COALESCE(p_notes, ''),
    now()
  )
  ON CONFLICT (student_id, lesson_id) DO UPDATE SET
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
    watched_ranges = v_merged_ranges,
    watch_percent = v_next_watch_percent,
    notes = COALESCE(p_notes, public.lesson_progress.notes),
    last_accessed_at = now();

  SELECT percent INTO v_pct FROM public.rpc_calculate_course_progress(p_course_id);
  RETURN COALESCE(v_pct, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_upsert_lesson_progress(
  uuid, uuid, boolean, integer, text, integer, jsonb
) TO authenticated;
