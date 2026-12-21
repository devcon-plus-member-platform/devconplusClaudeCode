import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../common/authz/roles.decorator';
import { RolesGuard } from '../common/authz/roles.guard';
import { IdParamDto } from '../common/dto/id-param.dto';
import { type DeleteAccountResult, UsersService } from '../users/users.service';
import { AdminService } from './admin.service';
import { ExportAttendanceQueryDto } from './dto/export-attendance-query.dto';
import { InviteOfficerDto } from './dto/invite-officer.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateRoleDto } from './dto/update-role.dto';

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('hq_admin')
export class AdminController {
  constructor(
    private readonly service: AdminService,
    private readonly users: UsersService,
  ) {}

  /**
   * GET /api/admin/users — hq_admin+: a page of profiles, the total match count,
   * and exact per-role counts. Omit `pageSize` to get every match.
   */
  @Get('users')
  getUsers(@Query() query: ListUsersQueryDto) {
    return this.service.getUsers(query);
  }

  /** GET /api/admin/users/:id/transactions — hq_admin+: recent point tx for a user */
  @Get('users/:id/transactions')
  getUserTransactions(@Param() { id }: IdParamDto) {
    return this.service.getUserTransactions(id);
  }

  /**
   * PATCH /api/admin/users/:id/role — hq_admin+: admin_update_user_role RPC.
   * Granting or modifying super_admin status is restricted to super_admin callers
   * (enforced in AdminService.updateUserRole).
   */
  @Patch('users/:id/role')
  @HttpCode(HttpStatus.OK)
  updateUserRole(
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateUserRole(id, dto.role, user.profile.role);
  }

  /**
   * DELETE /api/admin/users/:id — hq_admin+: delete a user's records, profile,
   * avatar and Firebase sign-in. Not your own account, and only a super_admin
   * can delete a super_admin (enforced in UsersService.deleteUserAsAdmin).
   */
  @Delete('users/:id')
  @HttpCode(HttpStatus.OK)
  deleteUser(
    @Param() { id }: IdParamDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteAccountResult> {
    return this.users.deleteUserAsAdmin(id, user);
  }

  /** GET /api/admin/analytics — hq_admin+: all 5 analytics RPCs + member/event counts */
  @Get('analytics')
  getAnalytics() {
    return this.service.getAnalytics();
  }

  /** GET /api/admin/events/creators — hq_admin+: id → full_name for officers/admins, to label events.created_by */
  @Get('events/creators')
  getEventCreators() {
    return this.service.getEventCreators();
  }

  /** GET /api/admin/attendance/export — hq_admin+: raw joined registrations for the attendance CSV export (service-role, bypasses RLS) */
  @Get('attendance/export')
  exportAttendance(@Query() query: ExportAttendanceQueryDto) {
    return this.service.exportAttendance(query);
  }

  /** POST /api/admin/officers/assign — hq_admin+: assign officer email + send invite */
  @Post('officers/assign')
  @HttpCode(HttpStatus.OK)
  assignOfficer(
    @Body() dto: InviteOfficerDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.assignOfficer(dto.email, dto.chapter_id, user.profile.full_name);
  }

  /** POST /api/admin/officers/invite — hq_admin+: email an officer-assignment invite */
  @Post('officers/invite')
  @HttpCode(HttpStatus.OK)
  inviteOfficer(
    @Body() dto: InviteOfficerDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.inviteOfficer(dto.email, dto.chapter_id, user.profile.full_name);
  }
}
