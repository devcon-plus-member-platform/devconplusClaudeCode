import { BadRequestException } from '@nestjs/common';
import type { SupabaseService } from '../supabase/supabase.service';
import { NotificationsRepository } from './notifications.repository';

/**
 * Minimal chainable stand-in for a supabase-js query: records every builder
 * call and resolves (it is awaited) to the queued response.
 */
function makeDb(response: Record<string, unknown>) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'select', 'insert', 'eq', 'gte', 'order', 'limit']) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => resolve(response);
  const supabase = { raw: builder } as unknown as SupabaseService;
  return { supabase, calls };
}

const SINCE = '2026-11-08T00:00:00.000Z';

describe('NotificationsRepository', () => {
  describe('findRecentByUser', () => {
    it('reads only this member’s rows since the cutoff, newest first, capped', async () => {
      const { supabase, calls } = makeDb({ data: [], error: null });
      await new NotificationsRepository(supabase).findRecentByUser('member-1', SINCE, 50);

      expect(calls).toContainEqual(['from', ['member_notifications']]);
      expect(calls).toContainEqual(['eq', ['user_id', 'member-1']]);
      expect(calls).toContainEqual(['gte', ['created_at', SINCE]]);
      expect(calls).toContainEqual(['order', ['created_at', { ascending: false }]]);
      expect(calls).toContainEqual(['limit', [50]]);
    });

    it('flattens the joined event into event_title / event_slug', async () => {
      const { supabase } = makeDb({
        data: [
          {
            id: 'n1', kind: 'registration_revoked', event_id: 'e1', message: 'msg',
            created_at: '2026-12-08T01:00:00.000Z', events: { title: 'DEVCON Summit', slug: 'devcon-summit' },
          },
          {
            id: 'n2', kind: 'registration_revoked', event_id: null, message: 'msg2',
            created_at: '2026-12-07T01:00:00.000Z', events: null,
          },
        ],
        error: null,
      });

      const rows = await new NotificationsRepository(supabase).findRecentByUser('member-1', SINCE, 50);

      expect(rows).toEqual([
        {
          id: 'n1', kind: 'registration_revoked', event_id: 'e1', event_title: 'DEVCON Summit',
          event_slug: 'devcon-summit', message: 'msg', created_at: '2026-12-08T01:00:00.000Z',
        },
        {
          id: 'n2', kind: 'registration_revoked', event_id: null, event_title: null,
          event_slug: null, message: 'msg2', created_at: '2026-12-07T01:00:00.000Z',
        },
      ]);
    });

    it.each(['PGRST205', '42P01'])(
      'returns [] when the table is not there yet (%s), so the inbox keeps working',
      async (code) => {
        const { supabase } = makeDb({ data: null, error: { code, message: 'missing' } });
        await expect(
          new NotificationsRepository(supabase).findRecentByUser('member-1', SINCE, 50),
        ).resolves.toEqual([]);
      },
    );

    it('throws on any other database error', async () => {
      const { supabase } = makeDb({ data: null, error: { code: '500', message: 'boom' } });
      await expect(
        new NotificationsRepository(supabase).findRecentByUser('member-1', SINCE, 50),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('create', () => {
    it('inserts the row as given', async () => {
      const { supabase, calls } = makeDb({ error: null });
      const row = { user_id: 'member-1', kind: 'registration_revoked' as const, event_id: 'e1', message: 'msg' };
      await new NotificationsRepository(supabase).create(row);

      expect(calls).toContainEqual(['from', ['member_notifications']]);
      expect(calls).toContainEqual(['insert', [row]]);
    });

    it('throws when the insert fails', async () => {
      const { supabase } = makeDb({ error: { code: '23503', message: 'fk' } });
      await expect(
        new NotificationsRepository(supabase).create({
          user_id: 'x', kind: 'registration_revoked', event_id: null, message: 'm',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
