import { Test } from '@nestjs/testing';
import { AuthenticatedUser, AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/authz/roles.guard';
import { UsersService } from '../users/users.service';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

const USER_ID = 'user-uuid-001';

const mockCaller = {
  firebaseUid: 'firebase-uid-caller',
  profileId: 'caller-uuid-001',
  profile: { role: 'hq_admin' },
} as AuthenticatedUser;

const mockAnalytics = {
  totalMembers: 42, totalEvents: 10, xpDistributed: 5000, activeChapters: 3,
  memberGrowth: [], xpByChapter: [], attendanceTrend: [],
};

function makeService() {
  return {
    getUsers:             jest.fn().mockResolvedValue([]),
    getUserTransactions:  jest.fn().mockResolvedValue([]),
    updateUserRole:       jest.fn().mockResolvedValue(undefined),
    getAnalytics:         jest.fn().mockResolvedValue(mockAnalytics),
    getEventCreators:     jest.fn().mockResolvedValue([]),
  };
}

function makeUsersService() {
  return {
    deleteUserAsAdmin: jest.fn().mockResolvedValue({ signInRemoved: true }),
  };
}

describe('AdminController', () => {
  let controller: AdminController;
  let service: ReturnType<typeof makeService>;
  let users: ReturnType<typeof makeUsersService>;

  beforeEach(async () => {
    service = makeService();
    users = makeUsersService();
    const module = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        { provide: AdminService, useValue: service },
        { provide: UsersService, useValue: users },
      ],
    })
      .overrideGuard(AuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true })
      .compile();
    controller = module.get(AdminController);
  });

  it('getUsers — delegates to service', async () => {
    await controller.getUsers({ page: 1, pageSize: 10 });
    expect(service.getUsers).toHaveBeenCalledWith({ page: 1, pageSize: 10 });
  });

  it('getUserTransactions — passes id param to service', async () => {
    await controller.getUserTransactions({ id: USER_ID });
    expect(service.getUserTransactions).toHaveBeenCalledWith(USER_ID);
  });

  it('updateUserRole — passes id param, role from body, and caller role (IDOR: userId from param only)', async () => {
    await controller.updateUserRole({ id: USER_ID }, { role: 'chapter_officer' }, mockCaller);
    expect(service.updateUserRole).toHaveBeenCalledWith(USER_ID, 'chapter_officer', 'hq_admin');
  });

  it('getAnalytics — returns merged analytics response', async () => {
    const result = await controller.getAnalytics();
    expect(service.getAnalytics).toHaveBeenCalled();
    expect(result).toEqual(mockAnalytics);
  });

  it('getEventCreators — delegates to service', async () => {
    await controller.getEventCreators();
    expect(service.getEventCreators).toHaveBeenCalled();
  });

  it('deleteUser — passes the id param and the caller to UsersService (rules live there)', async () => {
    const result = await controller.deleteUser({ id: USER_ID }, mockCaller);
    expect(users.deleteUserAsAdmin).toHaveBeenCalledWith(USER_ID, mockCaller);
    expect(result).toEqual({ signInRemoved: true });
  });
});
