import type { AuthenticatedUser } from '../auth/auth.guard';
import type { NotificationsRepository } from './notifications.repository';
import {
  NOTIFICATIONS_LIMIT,
  NOTIFICATIONS_LOOKBACK_DAYS,
  NotificationsService,
  REGISTRATION_REVOKED_MESSAGE,
} from './notifications.service';

function makeRepo() {
  return {
    create: jest.fn().mockResolvedValue(undefined),
    findRecentByUser: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<NotificationsRepository>;
}

const member = { firebaseUid: 'fb-1', profileId: 'member-1', profile: {} } as unknown as AuthenticatedUser;

describe('NotificationsService', () => {
  let repo: jest.Mocked<NotificationsRepository>;
  let service: NotificationsService;

  beforeEach(() => {
    repo = makeRepo();
    service = new NotificationsService(repo);
  });

  describe('listMine', () => {
    it('reads only the caller’s own notifications, from the lookback window, capped', async () => {
      const now = new Date('2026-12-08T00:00:00.000Z');
      await service.listMine(member, now);

      const since = new Date(now.getTime() - NOTIFICATIONS_LOOKBACK_DAYS * 86_400_000).toISOString();
      expect(repo.findRecentByUser).toHaveBeenCalledWith('member-1', since, NOTIFICATIONS_LIMIT);
    });
  });

  describe('notifyRegistrationRevoked', () => {
    it('saves a registration_revoked notice for the member and event', async () => {
      await expect(service.notifyRegistrationRevoked('member-1', 'event-1')).resolves.toBe(true);
      expect(repo.create).toHaveBeenCalledWith({
        user_id: 'member-1',
        kind: 'registration_revoked',
        event_id: 'event-1',
        message: REGISTRATION_REVOKED_MESSAGE,
      });
    });

    it('returns false instead of throwing when the notice cannot be saved', async () => {
      repo.create.mockRejectedValue(new Error('relation does not exist'));
      await expect(service.notifyRegistrationRevoked('member-1', 'event-1')).resolves.toBe(false);
    });
  });
});
