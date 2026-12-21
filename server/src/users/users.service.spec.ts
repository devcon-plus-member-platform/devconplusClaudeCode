import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthenticatedUser } from '../auth/auth.guard';
import { AppCacheService } from '../cache/app-cache.service';
import { FirebaseService } from '../firebase/firebase.service';
import type { Profile } from '../supabase/types';
import { UsersRepository } from './users.repository';
import { MAX_AVATAR_BYTES, UsersService } from './users.service';

// ── Fixtures ─────────────────────────────────────────────────────────────

const MOCK_USER_ID = '4a8e1b7c-0000-4000-a000-000000000001';

const mockProfile: Profile = {
  id: MOCK_USER_ID,
  email: 'user@devcon.ph',
  full_name: 'Test Member',
  username: 'testmember',
  school_or_company: null,
  chapter_id: 'chapter-uuid',
  role: 'member',
  avatar_url: null,
  spendable_points: 0,
  lifetime_points: 0,
  referral_code: null,
  pending_role: null,
  pending_chapter_id: null,
  auth_uid: 'firebase-uid',
  is_email_verified: true,
  linkedin_url: null,
  github_url: null,
  portfolio_url: null,
  interests: null,
  tech_stack: null,
  community_roles: null,
  created_at: '2026-01-01T00:00:00Z',
};

// Minimal real magic bytes for each accepted image type
const JPEG_HEADER  = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_HEADER   = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const GIF_HEADER   = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00]);
const WEBP_HEADER  = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const PDF_HEADER   = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
const SCRIPT_BYTES = Buffer.from([0x3c, 0x3f, 0x70, 0x68, 0x70, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

const makeFile = (
  buffer: Buffer,
  overrides: Partial<Express.Multer.File> = {},
): Express.Multer.File => ({
  fieldname: 'avatar',
  originalname: 'photo.jpg',
  encoding: '7bit',
  mimetype: 'image/jpeg',   // always client-declared — service ignores this
  buffer,
  size: buffer.length,
  stream: null!,
  destination: '',
  filename: '',
  path: '',
  ...overrides,
});

// ── Mock factories ────────────────────────────────────────────────────────

function makeUsersRepo() {
  return {
    findById:     jest.fn().mockResolvedValue(mockProfile),
    findByIdOrNull: jest.fn().mockResolvedValue(mockProfile),
    update:       jest.fn().mockResolvedValue(mockProfile),
    uploadAvatar: jest.fn().mockResolvedValue('https://cdn.supabase.co/avatars/user.jpg'),
    deleteAccount: jest.fn().mockResolvedValue(true),
    removeAvatarFiles: jest.fn().mockResolvedValue(undefined),
  };
}

function makeFirebase() {
  return {
    auth: {
      getUser:    jest.fn().mockResolvedValue({ uid: 'firebase-uid', disabled: false }),
      updateUser: jest.fn().mockResolvedValue(undefined),
      deleteUser: jest.fn().mockResolvedValue(undefined),
    },
  };
}

const firebaseNotFound = () =>
  Object.assign(new Error('There is no user record'), { code: 'auth/user-not-found' });

const asUser = (profile: Profile): AuthenticatedUser => ({
  firebaseUid: profile.auth_uid ?? 'firebase-uid',
  profileId: profile.id,
  profile,
});

function makeCache() {
  return {
    getOrSet: jest.fn((_k: string, _ttl: number, loader: () => unknown) => loader()),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
}

// ── Suite ─────────────────────────────────────────────────────────────────

describe('UsersService', () => {
  let service: UsersService;
  let repo: ReturnType<typeof makeUsersRepo>;
  let cache: ReturnType<typeof makeCache>;
  let firebase: ReturnType<typeof makeFirebase>;

  beforeEach(async () => {
    repo = makeUsersRepo();
    cache = makeCache();
    firebase = makeFirebase();
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: repo },
        { provide: AppCacheService, useValue: cache },
        { provide: FirebaseService, useValue: firebase },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  // ── getProfile ───────────────────────────────────────────────────────

  describe('getProfile', () => {
    it('delegates to repo.findById', async () => {
      await service.getProfile(MOCK_USER_ID);
      expect(repo.findById).toHaveBeenCalledWith(MOCK_USER_ID);
    });

    it('returns the profile from the repository', async () => {
      expect(await service.getProfile(MOCK_USER_ID)).toEqual(mockProfile);
    });
  });

  // ── updateProfile ────────────────────────────────────────────────────

  describe('updateProfile', () => {
    it('delegates to repo.update with the correct id and patch', async () => {
      const patch = { full_name: 'New Name', username: 'newhandle' };
      await service.updateProfile(MOCK_USER_ID, patch);
      expect(repo.update).toHaveBeenCalledWith(MOCK_USER_ID, patch);
    });

    it('returns the updated profile', async () => {
      const updated = { ...mockProfile, full_name: 'New Name' };
      repo.update.mockResolvedValue(updated);
      expect(await service.updateProfile(MOCK_USER_ID, { full_name: 'New Name' })).toEqual(updated);
    });

    it('busts the caller\'s auth-profile cache when authUid is provided', async () => {
      await service.updateProfile(MOCK_USER_ID, { full_name: 'New Name' }, 'firebase-uid');
      expect(cache.del).toHaveBeenCalledWith('authprofile:firebase-uid');
    });

    it('does not bust the cache when authUid is absent', async () => {
      await service.updateProfile(MOCK_USER_ID, { full_name: 'New Name' });
      expect(cache.del).not.toHaveBeenCalled();
    });
  });

  // ── uploadAvatar — magic-byte validation (positive) ──────────────────

  describe('uploadAvatar — magic bytes (positive)', () => {
    it.each([
      ['image/jpeg', JPEG_HEADER],
      ['image/png',  PNG_HEADER],
      ['image/gif',  GIF_HEADER],
      ['image/webp', WEBP_HEADER],
    ])('accepts %s based on buffer content', async (mime, header) => {
      const file = makeFile(header, { mimetype: mime });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).resolves.toBe(
        'https://cdn.supabase.co/avatars/user.jpg',
      );
      // Must call uploadAvatar with the DETECTED type, not the client-declared one
      expect(repo.uploadAvatar).toHaveBeenCalledWith(MOCK_USER_ID, header, mime);
    });

    it('uses detected MIME even when client declares wrong type', async () => {
      // Client lies and declares image/gif but sends a PNG
      const file = makeFile(PNG_HEADER, { mimetype: 'image/gif' });
      await service.uploadAvatar(MOCK_USER_ID, file);
      // Storage should receive 'image/png' (detected), not 'image/gif' (declared)
      expect(repo.uploadAvatar).toHaveBeenCalledWith(MOCK_USER_ID, PNG_HEADER, 'image/png');
    });
  });

  // ── uploadAvatar — magic-byte validation (negative) ──────────────────

  describe('uploadAvatar — magic bytes (negative)', () => {
    it('rejects a PDF buffer even when declared as image/jpeg', async () => {
      const file = makeFile(PDF_HEADER, { mimetype: 'image/jpeg' });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).rejects.toThrow(BadRequestException);
    });

    it('rejects a PHP script buffer even when declared as image/png', async () => {
      const file = makeFile(SCRIPT_BYTES, { mimetype: 'image/png' });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).rejects.toThrow(BadRequestException);
    });

    it('rejects a buffer too short to contain magic bytes', async () => {
      const file = makeFile(Buffer.from([0xff, 0xd8]));
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).rejects.toThrow(BadRequestException);
    });

    it('never calls repo.uploadAvatar when magic-byte check fails', async () => {
      const file = makeFile(PDF_HEADER, { mimetype: 'image/jpeg' });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).rejects.toThrow();
      expect(repo.uploadAvatar).not.toHaveBeenCalled();
    });
  });

  // ── uploadAvatar — size gate (defense-in-depth) ───────────────────────

  describe('uploadAvatar — size gate', () => {
    it('accepts a file exactly at the 10 MB limit', async () => {
      const buf = Buffer.concat([JPEG_HEADER, Buffer.alloc(MAX_AVATAR_BYTES - JPEG_HEADER.length)]);
      const file = makeFile(buf, { size: MAX_AVATAR_BYTES });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).resolves.toBeDefined();
    });

    it('rejects a file 1 byte over the limit', async () => {
      const buf = Buffer.concat([JPEG_HEADER, Buffer.alloc(MAX_AVATAR_BYTES - JPEG_HEADER.length + 1)]);
      const file = makeFile(buf, { size: MAX_AVATAR_BYTES + 1 });
      await expect(service.uploadAvatar(MOCK_USER_ID, file)).rejects.toThrow(BadRequestException);
    });
  });

  // ── uploadAvatar — profile persistence ───────────────────────────────

  describe('uploadAvatar — profile persistence', () => {
    it('persists avatar_url to the profile after upload (server owns the URL)', async () => {
      const file = makeFile(JPEG_HEADER);
      await service.uploadAvatar(MOCK_USER_ID, file);
      expect(repo.update).toHaveBeenCalledWith(
        MOCK_USER_ID,
        { avatar_url: 'https://cdn.supabase.co/avatars/user.jpg' },
      );
    });

    it('returns the public Storage URL', async () => {
      const file = makeFile(JPEG_HEADER);
      expect(await service.uploadAvatar(MOCK_USER_ID, file)).toBe(
        'https://cdn.supabase.co/avatars/user.jpg',
      );
    });
  });

  // ── deleteOwnAccount ─────────────────────────────────────────────────

  describe('deleteOwnAccount', () => {
    it('disables the sign-in, deletes the data, then deletes the sign-in', async () => {
      const result = await service.deleteOwnAccount(asUser(mockProfile));

      expect(firebase.auth.updateUser).toHaveBeenCalledWith('firebase-uid', { disabled: true });
      expect(repo.deleteAccount).toHaveBeenCalledWith(MOCK_USER_ID);
      expect(firebase.auth.deleteUser).toHaveBeenCalledWith('firebase-uid');
      expect(result).toEqual({ signInRemoved: true });

      const disabledAt = firebase.auth.updateUser.mock.invocationCallOrder[0];
      const dataDeletedAt = repo.deleteAccount.mock.invocationCallOrder[0];
      const signInDeletedAt = firebase.auth.deleteUser.mock.invocationCallOrder[0];
      expect(disabledAt).toBeLessThan(dataDeletedAt);
      expect(dataDeletedAt).toBeLessThan(signInDeletedAt);
    });

    it('clears the cached profile and removes the avatar files', async () => {
      await service.deleteOwnAccount(asUser(mockProfile));

      expect(cache.del).toHaveBeenCalledWith('authprofile:firebase-uid');
      expect(repo.removeAvatarFiles).toHaveBeenCalledWith(MOCK_USER_ID);
    });

    it('refuses a super_admin and changes nothing', async () => {
      repo.findByIdOrNull.mockResolvedValue({ ...mockProfile, role: 'super_admin' });

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow(ForbiddenException);
      expect(firebase.auth.updateUser).not.toHaveBeenCalled();
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });

    it('checks the role from the database, not the cached copy on the request', async () => {
      // The guard's cached profile still says member; the database says super_admin.
      repo.findByIdOrNull.mockResolvedValue({ ...mockProfile, role: 'super_admin' });
      const cachedAsMember = asUser({ ...mockProfile, role: 'member' });

      await expect(service.deleteOwnAccount(cachedAsMember)).rejects.toThrow(ForbiddenException);
      expect(repo.findByIdOrNull).toHaveBeenCalledWith(MOCK_USER_ID);
    });

    it('throws NotFound when the profile is already gone', async () => {
      repo.findByIdOrNull.mockResolvedValue(null);

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow(NotFoundException);
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });

    it('re-enables the sign-in and deletes nothing else when the data step fails', async () => {
      repo.deleteAccount.mockRejectedValue(new InternalServerErrorException('Nothing was deleted'));

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(firebase.auth.updateUser).toHaveBeenLastCalledWith('firebase-uid', { disabled: false });
      expect(firebase.auth.deleteUser).not.toHaveBeenCalled();
      expect(cache.del).not.toHaveBeenCalled();
      expect(repo.removeAvatarFiles).not.toHaveBeenCalled();
    });

    it('stops before touching any data when the sign-in cannot be disabled', async () => {
      firebase.auth.updateUser.mockRejectedValue(new Error('Firebase unavailable'));

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });

    it('leaves an already-disabled sign-in disabled when the data step fails', async () => {
      firebase.auth.getUser.mockResolvedValue({ uid: 'firebase-uid', disabled: true });
      repo.deleteAccount.mockRejectedValue(new InternalServerErrorException('Nothing was deleted'));

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow();
      expect(firebase.auth.updateUser).not.toHaveBeenCalled();
    });

    it('still deletes the data when Firebase no longer has the user', async () => {
      firebase.auth.getUser.mockRejectedValue(firebaseNotFound());
      firebase.auth.deleteUser.mockRejectedValue(firebaseNotFound());

      const result = await service.deleteOwnAccount(asUser(mockProfile));

      expect(repo.deleteAccount).toHaveBeenCalledWith(MOCK_USER_ID);
      expect(result).toEqual({ signInRemoved: true });
    });

    it('reports signInRemoved=false (and still succeeds) when the sign-in cannot be deleted', async () => {
      firebase.auth.deleteUser.mockRejectedValue(new Error('Firebase unavailable'));

      const result = await service.deleteOwnAccount(asUser(mockProfile));

      expect(repo.deleteAccount).toHaveBeenCalledWith(MOCK_USER_ID);
      expect(result).toEqual({ signInRemoved: false });
    });

    it('does not fail the deletion when the avatar cleanup fails', async () => {
      repo.removeAvatarFiles.mockRejectedValue(new Error('storage down'));

      await expect(service.deleteOwnAccount(asUser(mockProfile))).resolves.toEqual({
        signInRemoved: true,
      });
    });

    it('skips Firebase entirely for a profile that was never linked to a sign-in', async () => {
      repo.findByIdOrNull.mockResolvedValue({ ...mockProfile, auth_uid: null });

      const result = await service.deleteOwnAccount(asUser(mockProfile));

      expect(firebase.auth.getUser).not.toHaveBeenCalled();
      expect(firebase.auth.deleteUser).not.toHaveBeenCalled();
      expect(repo.deleteAccount).toHaveBeenCalledWith(MOCK_USER_ID);
      expect(result).toEqual({ signInRemoved: true });
    });

    it('throws NotFound (and leaves the sign-in disabled) when another request deleted it first', async () => {
      repo.deleteAccount.mockResolvedValue(false);

      await expect(service.deleteOwnAccount(asUser(mockProfile))).rejects.toThrow(NotFoundException);
      expect(firebase.auth.updateUser).toHaveBeenCalledTimes(1); // disabled, never re-enabled
      expect(firebase.auth.deleteUser).not.toHaveBeenCalled();
    });
  });

  // ── deleteUserAsAdmin ────────────────────────────────────────────────

  describe('deleteUserAsAdmin', () => {
    const TARGET_ID = '4a8e1b7c-0000-4000-a000-000000000002';
    const target: Profile = { ...mockProfile, id: TARGET_ID, auth_uid: 'target-firebase-uid' };
    const hqAdmin = asUser({ ...mockProfile, role: 'hq_admin' });
    const superAdmin = asUser({ ...mockProfile, role: 'super_admin' });

    beforeEach(() => {
      repo.findByIdOrNull.mockResolvedValue(target);
    });

    it('deletes another user and their sign-in', async () => {
      const result = await service.deleteUserAsAdmin(TARGET_ID, hqAdmin);

      expect(repo.deleteAccount).toHaveBeenCalledWith(TARGET_ID);
      expect(firebase.auth.deleteUser).toHaveBeenCalledWith('target-firebase-uid');
      expect(cache.del).toHaveBeenCalledWith('authprofile:target-firebase-uid');
      expect(result).toEqual({ signInRemoved: true });
    });

    it('refuses to delete your own account from the admin page', async () => {
      await expect(service.deleteUserAsAdmin(MOCK_USER_ID, hqAdmin)).rejects.toThrow(
        BadRequestException,
      );
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });

    it('does not let an hq_admin delete a super_admin', async () => {
      repo.findByIdOrNull.mockResolvedValue({ ...target, role: 'super_admin' });

      await expect(service.deleteUserAsAdmin(TARGET_ID, hqAdmin)).rejects.toThrow(ForbiddenException);
      expect(firebase.auth.updateUser).not.toHaveBeenCalled();
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });

    it('lets a super_admin delete another super_admin', async () => {
      repo.findByIdOrNull.mockResolvedValue({ ...target, role: 'super_admin' });

      await service.deleteUserAsAdmin(TARGET_ID, superAdmin);

      expect(repo.deleteAccount).toHaveBeenCalledWith(TARGET_ID);
    });

    it.each(['member', 'chapter_officer', 'hq_admin'] as const)(
      'lets an hq_admin delete a %s',
      async (role) => {
        repo.findByIdOrNull.mockResolvedValue({ ...target, role });

        await service.deleteUserAsAdmin(TARGET_ID, hqAdmin);

        expect(repo.deleteAccount).toHaveBeenCalledWith(TARGET_ID);
      },
    );

    it('throws NotFound for an unknown user id', async () => {
      repo.findByIdOrNull.mockResolvedValue(null);

      await expect(service.deleteUserAsAdmin(TARGET_ID, hqAdmin)).rejects.toThrow(NotFoundException);
      expect(repo.deleteAccount).not.toHaveBeenCalled();
    });
  });
});
