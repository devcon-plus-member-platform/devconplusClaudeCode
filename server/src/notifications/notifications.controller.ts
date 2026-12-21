import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { MemberNotification } from './notifications.repository';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  /** GET /api/notifications/mine — the caller's own recent personal notifications */
  @Get('mine')
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<MemberNotification[]> {
    return this.service.listMine(user);
  }
}
