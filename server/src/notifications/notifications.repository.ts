import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { BaseRepository } from '../common/repository/base.repository';
import { SupabaseService } from '../supabase/supabase.service';

/** Kinds a member notification can have. Keep in sync with the table's CHECK constraint. */
export type MemberNotificationKind = 'registration_revoked';

/** One personal notification, shaped for the member's inbox. */
export interface MemberNotification {
  id: string;
  kind: MemberNotificationKind;
  event_id: string | null;
  event_title: string | null;
  event_slug: string | null;
  message: string;
  created_at: string;
}

interface DbError {
  code?: string;
  message: string;
}

/**
 * True when the `member_notifications` table doesn't exist yet: the server was
 * deployed before migration 20261208_member_notifications. PostgREST reports
 * PGRST205 for a table missing from its schema cache; Postgres itself says 42P01.
 */
function isMissingTable(error: DbError): boolean {
  return error.code === 'PGRST205' || error.code === '42P01';
}

@Injectable()
export class NotificationsRepository extends BaseRepository {
  private readonly logger = new Logger(NotificationsRepository.name);

  constructor(supabase: SupabaseService) {
    super(supabase);
  }

  async create(row: {
    user_id: string;
    kind: MemberNotificationKind;
    event_id: string | null;
    message: string;
  }): Promise<void> {
    const { error } = await this.db.from('member_notifications').insert(row);
    if (error) throw new BadRequestException(error.message);
  }

  /**
   * A member's newest notifications since `sinceIso`, newest first, with the
   * event's title and slug. Returns [] (and logs) if the table isn't there yet,
   * so the inbox keeps working during a deploy-before-migration window.
   */
  async findRecentByUser(
    userId: string,
    sinceIso: string,
    limit: number,
  ): Promise<MemberNotification[]> {
    const { data, error } = await this.db
      .from('member_notifications')
      .select('id, kind, event_id, message, created_at, events(title, slug)')
      .eq('user_id', userId)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      if (isMissingTable(error as DbError)) {
        this.logger.warn('member_notifications table not found — apply migration 20261208_member_notifications');
        return [];
      }
      throw new BadRequestException(error.message);
    }

    return (data ?? []).map((raw) => {
      const row = raw as Record<string, unknown>;
      const ev = (Array.isArray(row.events) ? row.events[0] : row.events) as
        | { title?: string | null; slug?: string | null }
        | null
        | undefined;
      return {
        id:          row.id as string,
        kind:        row.kind as MemberNotificationKind,
        event_id:    (row.event_id ?? null) as string | null,
        event_title: ev?.title ?? null,
        event_slug:  ev?.slug ?? null,
        message:     row.message as string,
        created_at:  row.created_at as string,
      };
    });
  }
}
