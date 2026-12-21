import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AUTHENTICATED_USER_KEY, AuthGuard, type AuthenticatedUser } from '../auth/auth.guard';
import { RolesGuard } from '../common/authz/roles.guard';
import type { Profile, Registration } from '../supabase/types';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

const REG_ID   = 'reg-uuid-001';
const EVENT_ID = 'event-uuid-001';

const memberProfile:  Partial<Profile> = { id: 'member-1',  role: 'member',          chapter_id: 'ch-1' };
const officerProfile: Partial<Profile> = { id: 'officer-1', role: 'chapter_officer', chapter_id: 'ch-1' };

const mockMember:  AuthenticatedUser = { firebaseUid: 'fb-m', profileId: 'member-1',  profile: memberProfile  as Profile };
const mockOfficer: AuthenticatedUser = { firebaseUid: 'fb-o', profileId: 'officer-1', profile: officerProfile as Profile };

const mockReg: Partial<Registration> = { id: REG_ID, event_id: EVENT_ID, status: 'pending' };

const bulkResult = {
  requested: 2,
  succeeded: ['r1', 'r2'],
  failed: [],
  skipped: [],
  stoppedReason: null,
};

function makeService() {
  return {
    getMyRegistrations: jest.fn().mockResolvedValue([mockReg]),
    register:           jest.fn().mockResolvedValue(mockReg),
    cancelRegistration: jest.fn().mockResolvedValue(undefined),
    getEventRegistrants:jest.fn().mockResolvedValue([]),
    approveRegistration:jest.fn().mockResolvedValue(undefined),
    rejectRegistration: jest.fn().mockResolvedValue(undefined),
    revertRegistration: jest.fn().mockResolvedValue(undefined),
    revokeApproval:     jest.fn().mockResolvedValue({ notifiedInApp: true, emailed: true }),
    manualCheckin:      jest.fn().mockResolvedValue({ success: true, member_name: 'Juan', points_awarded: 200 }),
    bulkApprove:        jest.fn().mockResolvedValue(bulkResult),
    bulkReject:         jest.fn().mockResolvedValue(bulkResult),
  };
}

describe('RegistrationsController', () => {
  let controller: RegistrationsController;
  let service: ReturnType<typeof makeService>;

  beforeEach(async () => {
    service = makeService();
    const module = await Test.createTestingModule({
      controllers: [RegistrationsController],
      providers: [{ provide: RegistrationsService, useValue: service }],
    })
      .overrideGuard(AuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true })
      .compile();
    controller = module.get(RegistrationsController);
  });

  // ── Member ────────────────────────────────────────────────────────────────

  it('getMyRegistrations — scoped to caller from token', async () => {
    const result = await controller.getMyRegistrations(mockMember);
    expect(service.getMyRegistrations).toHaveBeenCalledWith(mockMember);
    expect(result).toEqual([mockReg]);
  });

  it('register — userId from token, eventId from body (IDOR: never from body)', async () => {
    await controller.register(mockMember, { eventId: EVENT_ID });
    expect(service.register).toHaveBeenCalledWith(mockMember, EVENT_ID, undefined);
  });

  it('cancelRegistration — ownership enforced via caller token, not body', async () => {
    await controller.cancelRegistration(mockMember, { id: REG_ID });
    expect(service.cancelRegistration).toHaveBeenCalledWith(mockMember, REG_ID);
  });

  // ── Organizer ─────────────────────────────────────────────────────────────

  it('getEventRegistrants — eventId from param, organizer from token', async () => {
    await controller.getEventRegistrants(mockOfficer, { id: EVENT_ID });
    expect(service.getEventRegistrants).toHaveBeenCalledWith(mockOfficer, EVENT_ID);
  });

  it('approveRegistration — organizerId from token prevents IDOR', async () => {
    await controller.approveRegistration(mockOfficer, { id: REG_ID });
    expect(service.approveRegistration).toHaveBeenCalledWith(mockOfficer, REG_ID);
  });

  it('rejectRegistration — organizerId from token', async () => {
    await controller.rejectRegistration(mockOfficer, { id: REG_ID });
    expect(service.rejectRegistration).toHaveBeenCalledWith(mockOfficer, REG_ID);
  });

  it('revertRegistration — organizerId from token', async () => {
    await controller.revertRegistration(mockOfficer, { id: REG_ID });
    expect(service.revertRegistration).toHaveBeenCalledWith(mockOfficer, REG_ID);
  });

  it('bulkApprove — eventId from param, ids from body, organizer from token', async () => {
    const result = await controller.bulkApprove(mockOfficer, { id: EVENT_ID }, {
      registrationIds: ['r1', 'r2'],
    });
    expect(service.bulkApprove).toHaveBeenCalledWith(mockOfficer, EVENT_ID, ['r1', 'r2']);
    expect(result).toEqual(bulkResult);
  });

  it('bulkReject — eventId from param, ids from body, organizer from token', async () => {
    await controller.bulkReject(mockOfficer, { id: EVENT_ID }, { registrationIds: ['r1', 'r2'] });
    expect(service.bulkReject).toHaveBeenCalledWith(mockOfficer, EVENT_ID, ['r1', 'r2']);
  });

  it('manualCheckin — organizerId from token (never from body)', async () => {
    const result = await controller.manualCheckin(mockOfficer, { id: REG_ID });
    expect(service.manualCheckin).toHaveBeenCalledWith(mockOfficer, REG_ID);
    expect(result).toEqual({ success: true, member_name: 'Juan', points_awarded: 200 });
  });

  // ── Revoke Approval ───────────────────────────────────────────────────────

  it('revokeApproval — regId from param, admin from token, returns what the member was told', async () => {
    const result = await controller.revokeApproval(mockOfficer, { id: REG_ID });
    expect(service.revokeApproval).toHaveBeenCalledWith(mockOfficer, REG_ID);
    expect(result).toEqual({ notifiedInApp: true, emailed: true });
  });

  describe('revoke route role gate (real RolesGuard)', () => {
    const guard = new RolesGuard(new Reflector());
    const contextFor = (role: Profile['role']) => {
      const user: AuthenticatedUser = {
        firebaseUid: 'fb', profileId: 'u-1', profile: { id: 'u-1', role, chapter_id: 'ch-1' } as Profile,
      };
      return {
        getHandler: () => RegistrationsController.prototype.revokeApproval,
        getClass: () => RegistrationsController,
        switchToHttp: () => ({ getRequest: () => ({ [AUTHENTICATED_USER_KEY]: user }) }),
      } as unknown as ExecutionContext;
    };

    it.each(['member', 'chapter_officer'] as const)('refuses a %s', (role) => {
      expect(() => guard.canActivate(contextFor(role))).toThrow(ForbiddenException);
    });

    it.each(['hq_admin', 'super_admin'] as const)('allows a %s', (role) => {
      expect(guard.canActivate(contextFor(role))).toBe(true);
    });

    it('leaves Undo rejection open to chapter officers', () => {
      const ctx = {
        ...contextFor('chapter_officer'),
        getHandler: () => RegistrationsController.prototype.revertRegistration,
      } as unknown as ExecutionContext;
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });
});
