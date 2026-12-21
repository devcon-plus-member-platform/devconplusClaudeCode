import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BaseRepository } from '../common/repository/base.repository';
import { SupabaseService } from '../supabase/supabase.service';
import type { Registration, RegistrantWithProfile } from '../supabase/types';
import { EVENT_LIST_COLUMNS, type EventListItem } from '../events/event-list.fields';

/**
 * A member's registration with its event attached, so My Tickets can render
 * every ticket without the event being in the (paginated) events list.
 * `event` is null only if the event row no longer exists.
 */
export interface RegistrationWithEvent extends Registration {
  event: EventListItem | null;
}

interface ManualCheckinRpcResult {
  success: boolean;
  member_name: string;
  points_awarded: number;
  error?: string;
}

interface ApproveRegistrationRpcResult {
  success: boolean;
  error?: string;
}

/** One custom registration question, as stored in `events.custom_form_schema`. */
export interface CustomFormField {
  id: string;
  label: string;
  required: boolean;
}

/** What a revoke needs to know: the row's current state plus who/what to notify. */
export interface RevokeContext {
  user_id: string;
  event_id: string;
  status: Registration['status'];
  checked_in: boolean;
  member_name: string | null;
  member_email: string | null;
  event_title: string | null;
  event_slug: string | null;
}

@Injectable()
export class RegistrationsRepository extends BaseRepository {
  constructor(supabase: SupabaseService) {
    super(supabase);
  }

  // ── Member ────────────────────────────────────────────────────────────────

  async findByUser(userId: string): Promise<RegistrationWithEvent[]> {
    const result = await this.db
      .from('event_registrations')
      .select(`*, event:events(${EVENT_LIST_COLUMNS})`)
      .eq('user_id', userId);
    return this.unwrap(
      result as { data: RegistrationWithEvent[] | null; error: { message: string } | null },
    );
  }

  /** Returns an existing cancelled row for this user+event, or null. */
  async findCancelled(eventId: string, userId: string): Promise<Registration | null> {
    const { data } = await this.db
      .from('event_registrations')
      .select('*')
      .eq('event_id', eventId)
      .eq('user_id', userId)
      .eq('status', 'cancelled')
      .maybeSingle();
    return (data ?? null) as Registration | null;
  }

  /** Re-registration: resets a cancelled row back to pending. */
  async reactivateCancelled(
    regId: string,
    formResponses?: Record<string, unknown> | null,
  ): Promise<Registration> {
    const result = await this.db
      .from('event_registrations')
      .update({
        status: 'pending',
        qr_code_token: null,
        // Overwrite prior answers on re-registration — the member just
        // re-submitted the form. `null` clears stale answers.
        form_responses: formResponses ?? null,
      })
      .eq('id', regId)
      .select()
      .single();
    return this.unwrap(
      result as { data: Registration | null; error: { message: string } | null },
    );
  }

  async insertRegistration(
    eventId: string,
    userId: string,
    formResponses?: Record<string, unknown> | null,
  ): Promise<Registration> {
    const result = await this.db
      .from('event_registrations')
      .insert({
        event_id: eventId,
        user_id: userId,
        form_responses: formResponses ?? null,
      })
      .select()
      .single();
    if (result.error?.message?.includes('registration_closed')) {
      throw new BadRequestException('Registration is closed for this event.');
    }
    return this.unwrap(
      result as { data: Registration | null; error: { message: string } | null },
    );
  }

  /** Cancel: owner-scoped — only updates if user_id matches. */
  async cancelRegistration(regId: string, userId: string): Promise<void> {
    const { error, count } = await this.db
      .from('event_registrations')
      .update({ status: 'cancelled', qr_code_token: null })
      .eq('id', regId)
      .eq('user_id', userId);
    if (error) throw new BadRequestException(error.message);
    if (count === 0) throw new NotFoundException('Registration not found or not owned by caller');
  }

  // ── Organizer ─────────────────────────────────────────────────────────────

  /** Fetches all non-cancelled registrations for an event, joined with member profile. */
  async findByEvent(eventId: string): Promise<RegistrantWithProfile[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (this.db as any)
      .from('event_registrations')
      .select('id, status, registered_at, checked_in, approved_at, qr_code_token, form_responses, user_id, event_id, profiles(full_name, email, school_or_company)')
      .eq('event_id', eventId)
      .neq('status', 'cancelled');

    if (error) throw new BadRequestException((error as { message: string }).message);

    return (data ?? []).map((row: Record<string, unknown>) => {
      const p = Array.isArray(row.profiles) ? (row.profiles as unknown[])[0] : row.profiles;
      const pObj = p as { full_name?: string; email?: string; school_or_company?: string } | null;
      return {
        id:                (row.id ?? '') as string,
        event_id:          (row.event_id ?? '') as string,
        user_id:           (row.user_id ?? '') as string,
        status:            (row.status ?? 'pending') as Registration['status'],
        qr_code_token:     (row.qr_code_token ?? null) as string | null,
        checked_in:        Boolean(row.checked_in),
        registered_at:     (row.registered_at ?? null) as string | null,
        approved_at:       (row.approved_at ?? null) as string | null,
        member_name:       pObj?.full_name ?? 'Unknown',
        member_email:      pObj?.email ?? '',
        school_or_company: pObj?.school_or_company ?? '',
        form_responses:    (row.form_responses ?? null) as Record<string, unknown> | null,
      } satisfies RegistrantWithProfile;
    });
  }

  /**
   * Loads chapter scope for an event. Distinguishes a missing event from an
   * existing HQ/program event that has no chapter:
   *   - returns `null`                 → event does not exist
   *   - returns `{ chapterId: null }`  → event exists but is HQ-scope (no chapter)
   *   - returns `{ chapterId: '…' }`   → event exists and belongs to a chapter
   */
  async findEventChapterScope(
    eventId: string,
  ): Promise<{ chapterId: string | null } | null> {
    const { data } = await this.db
      .from('events')
      .select('chapter_id')
      .eq('id', eventId)
      .maybeSingle();
    if (!data) return null;
    return { chapterId: (data.chapter_id ?? null) as string | null };
  }

  /**
   * Loads an event's custom registration questions. Returns `[]` when the event
   * has no custom form (or does not exist) — callers treat that as "nothing to
   * validate", never as an error.
   */
  async findEventFormSchema(eventId: string): Promise<CustomFormField[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (this.db as any)
      .from('events')
      .select('custom_form_schema')
      .eq('id', eventId)
      .maybeSingle();
    const schema = (data as { custom_form_schema?: unknown } | null)?.custom_form_schema;
    return Array.isArray(schema) ? (schema as CustomFormField[]) : [];
  }

  /** Loads registration to get event_id for chapter-scope check. */
  async findRegistrationEventId(regId: string): Promise<string | null> {
    const { data } = await this.db
      .from('event_registrations')
      .select('event_id')
      .eq('id', regId)
      .maybeSingle();
    return (data?.event_id ?? null) as string | null;
  }

  /**
   * Every registration id + status for an event.
   *
   * Deliberately NOT filtered with `.in('id', ids)` — 200 UUIDs inline is ~7.4 KB
   * of query string and risks PostgREST/nginx header limits. An event tops out at
   * a few hundred rows, so one unfiltered read is both cheaper and safer.
   */
  async findEventRegistrationStatuses(
    eventId: string,
  ): Promise<{ id: string; status: string }[]> {
    const { data, error } = await this.db
      .from('event_registrations')
      .select('id, status')
      .eq('event_id', eventId);
    if (error) throw new BadRequestException(error.message);
    return (data ?? []) as { id: string; status: string }[];
  }

  /**
   * Rejects only PENDING rows belonging to `eventId`.
   *
   * The `event_id` filter is defence-in-depth behind the service-level scope check
   * — never drop it. The `status = 'pending'` filter is what makes it impossible
   * for a mistaken bulk action to un-approve confirmed attendees.
   *
   * `.select('id')` returns the ids actually updated (PostgREST returns no rows
   * without it) so the caller can report partial success. Chunked at 50 to keep
   * the `in.(...)` query string small.
   */
  async rejectRegistrationsInEvent(eventId: string, regIds: string[]): Promise<string[]> {
    const updated: string[] = [];
    for (let i = 0; i < regIds.length; i += 50) {
      const { data, error } = await this.db
        .from('event_registrations')
        .update({ status: 'rejected' })
        .eq('event_id', eventId)
        .eq('status', 'pending')
        .in('id', regIds.slice(i, i + 50))
        .select('id');
      if (error) throw new BadRequestException(error.message);
      updated.push(...(data ?? []).map((r) => (r as { id: string }).id));
    }
    return updated;
  }

  async approveRegistration(
    regId: string,
    organizerId: string,
  ): Promise<ApproveRegistrationRpcResult> {
    const { data, error } = await this.db.rpc('approve_registration_with_capacity' as never, {
      p_registration_id: regId,
      p_organizer_id:    organizerId,
    } as never);
    if (error) throw new BadRequestException(error.message);
    return data as ApproveRegistrationRpcResult;
  }

  async rejectRegistration(regId: string): Promise<void> {
    const { error } = await this.db
      .from('event_registrations')
      .update({ status: 'rejected' })
      .eq('id', regId);
    if (error) throw new BadRequestException(error.message);
  }

  /**
   * "Undo rejection": moves a REJECTED row back to pending.
   *
   * The `status = 'rejected'` filter is the guard. Without it this endpoint could
   * also un-approve (even checked-in) registrations, side-stepping the HQ-only,
   * not-after-check-in rules of `revokeApproval`. Returns false when no rejected
   * row matched.
   */
  async revertRegistration(regId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('event_registrations')
      .update({ status: 'pending', approved_at: null, qr_code_token: null })
      .eq('id', regId)
      .eq('status', 'rejected')
      .select('id');
    if (error) throw new BadRequestException(error.message);
    return (data ?? []).length > 0;
  }

  /** Current state of one registration plus the member/event details a revoke reports on. */
  async findRevokeContext(regId: string): Promise<RevokeContext | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (this.db as any)
      .from('event_registrations')
      .select('user_id, event_id, status, checked_in, profiles(full_name, email), events(title, slug)')
      .eq('id', regId)
      .maybeSingle();
    if (error) throw new BadRequestException((error as { message: string }).message);
    if (!data) return null;

    const row = data as Record<string, unknown>;
    const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as Record<string, unknown> | null;
    const profile = one(row.profiles);
    const event = one(row.events);
    return {
      user_id:      row.user_id as string,
      event_id:     row.event_id as string,
      status:       (row.status ?? 'pending') as Registration['status'],
      checked_in:   Boolean(row.checked_in),
      member_name:  (profile?.full_name ?? null) as string | null,
      member_email: (profile?.email ?? null) as string | null,
      event_title:  (event?.title ?? null) as string | null,
      event_slug:   (event?.slug ?? null) as string | null,
    };
  }

  /**
   * Revoke Approval: approved → pending, clearing the approval time and the
   * ticket token, in ONE conditional UPDATE.
   *
   * `status = 'approved' AND checked_in = false` is checked by the same write
   * that changes the row, so a door check-in landing at the same moment can't
   * be undone: whichever write lands first wins, and the other matches nothing.
   * Points are only ever awarded at check-in, so a row that passes this guard
   * has no points to reverse. Returns false when nothing matched.
   */
  async revokeApproval(regId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('event_registrations')
      .update({ status: 'pending', approved_at: null, qr_code_token: null })
      .eq('id', regId)
      .eq('status', 'approved')
      .eq('checked_in', false)
      .select('id');
    if (error) throw new BadRequestException(error.message);
    return (data ?? []).length > 0;
  }

  async manualCheckin(
    regId: string,
    organizerId: string,
  ): Promise<ManualCheckinRpcResult> {
    const { data, error } = await this.db.rpc('manual_checkin' as never, {
      p_registration_id: regId,
      p_organizer_id:    organizerId,
    } as never);
    if (error) throw new BadRequestException(error.message);
    return data as ManualCheckinRpcResult;
  }
}
