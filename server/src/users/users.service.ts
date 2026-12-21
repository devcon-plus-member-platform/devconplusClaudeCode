import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.guard';
import { AppCacheService } from '../cache/app-cache.service';
import { CacheKeys } from '../cache/cache-keys';
import { isFirebaseUserNotFound } from '../firebase/firebase-errors';
import { FirebaseService } from '../firebase/firebase.service';
import type { Profile } from '../supabase/types';
import type { CompleteProfileDto } from './dto/complete-profile.dto';
import type { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersRepository } from './users.repository';

export const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB

// Magic-byte signatures for the four accepted image formats.
// Inspecting the buffer content prevents clients from lying about MIME type.
const MAGIC_BYTES: Array<{ mime: string; check: (b: Buffer) => boolean }> = [
  { mime: 'image/jpeg', check: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png',  check: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/gif',  check: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  // WebP: "RIFF" at 0-3, "WEBP" at 8-11
  {
    mime: 'image/webp',
    check: (b) =>
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
];

function detectMimeFromBuffer(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  for (const { mime, check } of MAGIC_BYTES) {
    if (check(buffer)) return mime;
  }
  return null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** What happened to the person's Firebase sign-in after their data was deleted. */
export interface DeleteAccountResult {
  /**
   * true:  the sign-in was deleted, or there wasn't one.
   * false: it couldn't be deleted. It stays disabled, so it can't be used.
   */
  signInRemoved: boolean;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly usersRepo: UsersRepository,
    private readonly cache: AppCacheService,
    private readonly firebase: FirebaseService,
  ) {}

  // GET /api/users/me reads fresh (never the cached guard profile), so the
  // profile screen always shows current points/fields. The authUid busts below
  // only refresh the AuthGuard's authz cache for this same user.

  getProfile(userId: string): Promise<Profile> {
    return this.usersRepo.findById(userId);
  }

  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
    authUid?: string | null,
  ): Promise<Profile> {
    const profile = await this.usersRepo.update(userId, dto as Partial<Profile>);
    await this.invalidateAuthProfile(authUid);
    return profile;
  }

  isUsernameAvailable(username: string): Promise<boolean> {
    return this.usersRepo.isUsernameAvailable(username);
  }

  /**
   * One-time profile completion for OAuth users (null username after exchange).
   * Allowed to set chapter_id ONLY while the profile is still incomplete — once a
   * username exists the profile is "complete" and chapter changes must go through
   * the organizer-upgrade workflow instead.
   */
  async completeProfile(
    userId: string,
    dto: CompleteProfileDto,
    authUid?: string | null,
  ): Promise<Profile> {
    const existing = await this.usersRepo.findById(userId);
    if (existing.username) {
      throw new ConflictException('Profile already completed');
    }
    const username = dto.username.toLowerCase();
    if (!(await this.usersRepo.isUsernameAvailable(username))) {
      throw new ConflictException('Username is already taken');
    }
    const profile = await this.usersRepo.update(userId, {
      full_name: dto.full_name,
      username,
      chapter_id: dto.chapter_id,
    });
    await this.invalidateAuthProfile(authUid);
    return profile;
  }

  /**
   * DELETE /api/users/me: any role except super_admin. A super_admin is deleted
   * by another super_admin from Admin → Users, so the platform can't lose its
   * last one by accident.
   */
  async deleteOwnAccount(user: AuthenticatedUser): Promise<DeleteAccountResult> {
    // Re-read the profile instead of trusting the guard's cached copy (up to 30 s old).
    const profile = await this.usersRepo.findByIdOrNull(user.profileId);
    if (!profile) throw new NotFoundException('Account not found');
    if (profile.role === 'super_admin') {
      throw new ForbiddenException(
        "Super admin accounts can't be deleted here. Ask another super admin to delete it from Admin → Users.",
      );
    }
    const result = await this.deleteAccount(profile);
    this.logger.log(`Account ${profile.id} deleted by its owner`);
    return result;
  }

  /**
   * DELETE /api/admin/users/:id (hq_admin+). Admins delete their own account from
   * Privacy & Security instead, and only a super_admin can delete a super_admin
   * (the same rule AdminService.updateUserRole applies to role changes).
   */
  async deleteUserAsAdmin(targetId: string, actor: AuthenticatedUser): Promise<DeleteAccountResult> {
    if (targetId === actor.profileId) {
      throw new BadRequestException(
        "You can't delete your own account here. Use Privacy & Security in your profile.",
      );
    }
    const target = await this.usersRepo.findByIdOrNull(targetId);
    if (!target) throw new NotFoundException('User not found');
    if (target.role === 'super_admin' && actor.profile.role !== 'super_admin') {
      throw new ForbiddenException('Only a super admin can delete a super admin account.');
    }
    const result = await this.deleteAccount(target);
    this.logger.log(`Account ${target.id} deleted by admin ${actor.profileId}`);
    return result;
  }

  async uploadAvatar(
    userId: string,
    file: Express.Multer.File,
    authUid?: string | null,
  ): Promise<string> {
    // Multer limits enforce the size cap before the buffer is materialized,
    // but we keep this check as defense-in-depth.
    if (file.size > MAX_AVATAR_BYTES) {
      throw new BadRequestException('Image must be under 10 MB');
    }

    // Inspect actual buffer content — client-declared mimetype is not trusted.
    const detectedMime = detectMimeFromBuffer(file.buffer);
    if (!detectedMime) {
      throw new BadRequestException('File does not appear to be a supported image (JPEG, PNG, WebP, or GIF)');
    }

    // Upload using the detected type so Storage sets the correct Content-Type.
    const avatarUrl = await this.usersRepo.uploadAvatar(userId, file.buffer, detectedMime);

    // Persist the URL server-side so callers cannot inject arbitrary URLs.
    await this.usersRepo.update(userId, { avatar_url: avatarUrl });
    await this.invalidateAuthProfile(authUid);

    return avatarUrl;
  }

  /**
   * Deletes everything for one person. The order keeps every failure safe:
   *  1. Block their Firebase sign-in, so no new session can start (and no new
   *     profile can be created at sign-in) while their data is deleted.
   *     If this fails, stop: nothing has changed.
   *  2. Delete their records and profile in one transaction.
   *     If this fails, unblock the sign-in: nothing has changed.
   *  3. Clear the cached profile and remove the avatar file.
   *  4. Delete the sign-in. If this fails, it stays blocked, so it can't be used.
   */
  private async deleteAccount(profile: Profile): Promise<DeleteAccountResult> {
    const authUid = profile.auth_uid;
    const blockedByUs = authUid ? await this.blockSignIn(authUid) : false;

    let deleted: boolean;
    try {
      deleted = await this.usersRepo.deleteAccount(profile.id);
    } catch (err) {
      if (blockedByUs && authUid) await this.unblockSignIn(authUid);
      throw err;
    }
    if (!deleted) {
      // Another request deleted this profile a moment ago; it finishes the cleanup.
      throw new NotFoundException('Account not found');
    }

    // A still-valid ID token must not ride the cached profile until the TTL expires.
    await this.invalidateAuthProfile(authUid);
    await this.removeAvatarSafe(profile.id);
    const signInRemoved = authUid ? await this.deleteSignIn(authUid) : true;
    return { signInRemoved };
  }

  /** Disables the Firebase user. Returns true only if this call is what disabled it. */
  private async blockSignIn(authUid: string): Promise<boolean> {
    try {
      const fbUser = await this.firebase.auth.getUser(authUid);
      if (fbUser.disabled) return false;
      await this.firebase.auth.updateUser(authUid, { disabled: true });
      return true;
    } catch (err) {
      if (isFirebaseUserNotFound(err)) return false;
      this.logger.error(`Could not disable sign-in for uid=${authUid} before deletion: ${errorMessage(err)}`);
      throw new ServiceUnavailableException(
        'The account could not be deleted right now. Nothing was deleted. Please try again.',
      );
    }
  }

  private async unblockSignIn(authUid: string): Promise<void> {
    try {
      await this.firebase.auth.updateUser(authUid, { disabled: false });
    } catch (err) {
      this.logger.error(
        `Deletion failed and the sign-in for uid=${authUid} could not be re-enabled: ${errorMessage(err)}`,
      );
    }
  }

  /** Deletes the Firebase user. Returns false if it couldn't (it then stays disabled). */
  private async deleteSignIn(authUid: string): Promise<boolean> {
    try {
      await this.firebase.auth.deleteUser(authUid);
      return true;
    } catch (err) {
      if (isFirebaseUserNotFound(err)) return true;
      this.logger.error(
        `Account data deleted, but Firebase user uid=${authUid} could not be deleted (it stays disabled): ${errorMessage(err)}`,
      );
      return false;
    }
  }

  private async removeAvatarSafe(userId: string): Promise<void> {
    try {
      await this.usersRepo.removeAvatarFiles(userId);
    } catch (err) {
      this.logger.warn(`Avatar cleanup failed for deleted profile ${userId}: ${errorMessage(err)}`);
    }
  }

  /** Bust the AuthGuard's cached profile for this user (no-op when authUid absent). */
  private invalidateAuthProfile(authUid?: string | null): Promise<void> {
    if (!authUid) return Promise.resolve();
    return this.cache.del(CacheKeys.authProfile(authUid));
  }
}
