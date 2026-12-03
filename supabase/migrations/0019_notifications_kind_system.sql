-- Migration 0019: Allow 'system', 'content_update', 'content_correction' in notifications.kind CHECK constraint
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
      'content_update',
      'content_correction',
      'moderation',
      'system'
    )
  );
