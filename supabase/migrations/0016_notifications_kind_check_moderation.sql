-- ============================================================================
-- ATHAR ACADEMY — Migration 0016
-- Extend public.notifications.kind CHECK constraint to allow server-side
-- Workflow 04 content_change and moderation notifications.
-- ============================================================================

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check
  CHECK (
    kind IN (
      'lesson',
      'announcement',
      'reply',
      'message',
      'update',
      'enrollment',
      'content_change',
      'moderation'
    )
  );

