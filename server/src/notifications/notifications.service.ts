import { Injectable, Logger } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.guard';
import { NotificationsRepository, type MemberNotification } from './notifications.repository';

/** How far back the inbox looks, and how many rows it returns at most. */
export const NOTIFICATIONS_LOOKBACK_DAYS = 30;
export const NOTIFICATIONS_LIMIT = 50;

export const REGISTRATION_REVOKED_MESSAGE =
  'Your approval for this event was withdrawn by the DEVCON+ HQ team, usually to correct a mistake. ' +
  "Your registration is back to pending, so your QR ticket won't work for now. " +
  "We'll email you if you're approved.";

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly repo: NotificationsRepository) {}

  /** The caller's own recent notifications. Always scoped to the token's profile id. */
  listMine(user: AuthenticatedUser, now: Date = new Date()): Promise<MemberNotification[]> {
    const since = new Date(now.getTime() - NOTIFICATIONS_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    return this.repo.findRecentByUser(user.profileId, since.toISOString(), NOTIFICATIONS_LIMIT);
  }

  /**
   * Records an in-app "your approval was revoked" notice for a member.
   * Best-effort: returns false (and logs) instead of throwing, because the
   * revoke itself has already happened and must not be reported as failed.
   */
  async notifyRegistrationRevoked(userId: string, eventId: string): Promise<boolean> {
    try {
      await this.repo.create({
        user_id: userId,
        kind: 'registration_revoked',
        event_id: eventId,
        message: REGISTRATION_REVOKED_MESSAGE,
      });
      return true;
    } catch (err) {
      this.logger.warn(
        `In-app revoke notice not saved — user=${userId} event=${eventId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }
}
