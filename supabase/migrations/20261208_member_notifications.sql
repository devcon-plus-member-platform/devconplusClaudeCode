-- ============================================================
-- Migration: 20261208_member_notifications
-- Description: Personal, per-member in-app notifications, shown in the
--              member's /notifications inbox next to event announcements.
--              First (and for now only) kind: 'registration_revoked', written
--              when an HQ Admin revokes a registration approval.
--
--              Additive only: one new table + index. No existing table, row
--              or policy changes.
--
--              Written/read exclusively through the NestJS gateway
--              (service-role client). RLS is enabled with NO policies and the
--              browser roles' privileges are revoked, so the bridge JWT can't
--              read or write it through PostgREST. Not added to the
--              supabase_realtime publication (polling-first: the inbox picks
--              new rows up on its 60 s poll).
--
--              Rows cascade-delete with the member's profile (account
--              deletion) and with the event.
-- Run order: after 20261119_event_categories_v2.sql. Apply BEFORE deploying the
--            server that writes it (the server degrades gracefully without it:
--            the inbox just shows no personal notifications).
-- ============================================================

CREATE TABLE IF NOT EXISTS public.member_notifications (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('registration_revoked')),
  event_id    uuid        REFERENCES public.events(id) ON DELETE CASCADE,
  message     text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- The inbox reads one member's newest rows.
CREATE INDEX IF NOT EXISTS member_notifications_user_created_idx
  ON public.member_notifications (user_id, created_at DESC);

-- Gateway-only table: deny the browser roles entirely (defence in depth on top
-- of RLS with no policies). The service role bypasses both.
ALTER TABLE public.member_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_notifications FROM anon, authenticated;
