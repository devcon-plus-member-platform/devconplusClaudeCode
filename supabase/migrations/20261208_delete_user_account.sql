-- ============================================================
-- Migration: 20261208_delete_user_account
-- Description: Complete account deletion, run by the NestJS gateway for
--   - a member deleting their own account   (DELETE /api/users/me)
--   - an HQ Admin deleting a user           (DELETE /api/admin/users/:id)
--
-- Why this exists:
--   * Twelve foreign keys point at profiles with no ON DELETE rule, so a bare
--     `DELETE FROM profiles` fails for anyone who has points, registrations or
--     reward claims (every member gets signup points).
--   * The old delete_own_account() finds the user with auth.uid(), which is
--     NULL when the gateway calls it with the service role, so it deletes
--     nothing.
--
-- delete_user_account(p_user_id) takes the profile id explicitly and runs as
-- one transaction: either everything below happens, or nothing does.
--
--   Deleted (the person's own records):
--     reward_redemptions, point_transactions, event_registrations, then the
--     profile. ON DELETE CASCADE then removes mission_participants,
--     mission_submissions, organizer_upgrade_requests, volunteer_applications,
--     referrals and member_notifications.
--
--   Kept, with the link to the person cleared (other people rely on them):
--     events.created_by, news_posts.author_id, event_announcements.organizer_id,
--     and the reviewed_by / created_by / applied_user_id audit columns.
--
-- The gateway blocks the person's Firebase sign-in before calling this, and
-- deletes the sign-in and avatar file after it succeeds.
--
-- Additive and safe to re-run. Callable by service_role only.
-- Run order: after 20261119_event_categories_v2.sql
-- ============================================================
--
-- ⚠️ LIVE-DB DRIFT: before applying to production, list the foreign keys that
--    point at profiles and confirm every NO ACTION row is handled below.
--    Read-only:
--
--      SELECT c.conrelid::regclass AS table_name, a.attname AS column_name,
--             CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL'
--                  WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT'
--                  ELSE 'SET DEFAULT' END AS on_delete
--      FROM pg_constraint c
--      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
--      WHERE c.contype = 'f' AND c.confrelid = 'public.profiles'::regclass
--      ORDER BY on_delete, c.conrelid::regclass::text, a.attname;
--
--    Expected NO ACTION rows (12): event_announcements.organizer_id,
--    event_registrations.user_id, events.created_by, mission_submissions.reviewed_by,
--    news_posts.author_id, officer_email_assignments.applied_user_id,
--    officer_email_assignments.created_by, organizer_upgrade_requests.reviewed_by,
--    point_transactions.user_id, reward_redemptions.reviewed_by,
--    reward_redemptions.user_id, volunteer_applications.reviewed_by.
--    An unlisted one makes deletion fail safely (nothing is deleted) until it
--    is added here.
-- ============================================================


-- ============================================================
-- (a) Announcements outlive a deleted organizer.
--     Dropping NOT NULL only changes the column definition: no rows are
--     rewritten or modified. A no-op if already nullable.
-- ============================================================
ALTER TABLE public.event_announcements ALTER COLUMN organizer_id DROP NOT NULL;


-- ============================================================
-- (b) delete_user_account(p_user_id uuid) RETURNS boolean
--     true  -> the profile and its records were deleted
--     false -> no profile has that id (nothing changed)
-- ============================================================
CREATE OR REPLACE FUNCTION public.delete_user_account(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'delete_user_account: p_user_id is required';
  END IF;

  -- Lock the profile first so concurrent writes for this person wait for us.
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Shared records stay; only the link to this person is cleared.
  UPDATE public.events                     SET created_by      = NULL WHERE created_by      = p_user_id;
  UPDATE public.news_posts                 SET author_id       = NULL WHERE author_id       = p_user_id;
  UPDATE public.event_announcements        SET organizer_id    = NULL WHERE organizer_id    = p_user_id;
  UPDATE public.organizer_upgrade_requests SET reviewed_by     = NULL WHERE reviewed_by     = p_user_id;
  UPDATE public.volunteer_applications     SET reviewed_by     = NULL WHERE reviewed_by     = p_user_id;
  UPDATE public.reward_redemptions         SET reviewed_by     = NULL WHERE reviewed_by     = p_user_id;
  UPDATE public.mission_submissions        SET reviewed_by     = NULL WHERE reviewed_by     = p_user_id;
  UPDATE public.officer_email_assignments  SET created_by      = NULL WHERE created_by      = p_user_id;
  UPDATE public.officer_email_assignments  SET applied_user_id = NULL WHERE applied_user_id = p_user_id;

  -- The person's own records.
  DELETE FROM public.reward_redemptions  WHERE user_id = p_user_id;
  DELETE FROM public.point_transactions  WHERE user_id = p_user_id;
  DELETE FROM public.event_registrations WHERE user_id = p_user_id;

  -- The profile itself; ON DELETE CASCADE removes the rest.
  DELETE FROM public.profiles WHERE id = p_user_id;

  RETURN true;
END;
$$;


-- ============================================================
-- (c) Gateway only. Without this, Supabase's default grants would let any
--     signed-in user call it through PostgREST and delete any account.
--     (mirrors 20260622_lockdown_security_definer_rpcs.sql)
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.delete_user_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.delete_user_account(uuid) TO service_role;
