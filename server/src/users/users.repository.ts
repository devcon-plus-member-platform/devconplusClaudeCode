import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';

import { BaseRepository } from '../common/repository/base.repository';
import { SupabaseService } from '../supabase/supabase.service';
import type { Profile } from '../supabase/types';

const ALLOWED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

@Injectable()
export class UsersRepository extends BaseRepository {
  private readonly logger = new Logger(UsersRepository.name);

  constructor(supabase: SupabaseService) {
    super(supabase);
  }

  async findById(id: string): Promise<Profile> {
    const result = await this.db
      .from('profiles')
      .select('*')
      .eq('id', id)
      .single();
    return this.unwrap(result as { data: Profile | null; error: { message: string } | null });
  }

  /** Like findById, but returns null instead of failing when no profile has that id. */
  async findByIdOrNull(id: string): Promise<Profile | null> {
    const result = await this.db
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    return this.unwrapMaybe(result as { data: Profile | null; error: { message: string } | null });
  }

  async isUsernameAvailable(username: string): Promise<boolean> {
    const { data } = await this.db
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();
    return !data;
  }

  /**
   * Deletes a person's records and profile in one transaction via the
   * delete_user_account() function (20261208_delete_user_account.sql): either
   * everything is deleted or nothing is. Shared records they created (events,
   * posts, announcements, reviews) are kept with the link to them cleared.
   *
   * Returns false when no profile has that id (nothing changed).
   */
  async deleteAccount(userId: string): Promise<boolean> {
    const { data, error } = await this.db.rpc('delete_user_account', { p_user_id: userId });
    if (error) {
      this.logger.error(`delete_user_account failed for profile ${userId}: ${error.message}`);
      throw new InternalServerErrorException(
        'The account could not be deleted. Nothing was deleted. Please try again.',
      );
    }
    return data === true;
  }

  /** Removes every file in the person's avatars/<userId>/ folder. */
  async removeAvatarFiles(userId: string): Promise<void> {
    const bucket = this.db.storage.from('avatars');
    const { data, error } = await bucket.list(userId);
    if (error) throw new InternalServerErrorException(`Avatar listing failed: ${error.message}`);

    const paths = (data ?? []).map((file) => `${userId}/${file.name}`);
    if (paths.length === 0) return;

    const { error: removeError } = await bucket.remove(paths);
    if (removeError) throw new InternalServerErrorException(`Avatar removal failed: ${removeError.message}`);
  }

  async update(id: string, patch: Partial<Profile>): Promise<Profile> {
    const result = await this.db
      .from('profiles')
      .update(patch as Record<string, unknown>)
      .eq('id', id)
      .select()
      .single();
    return this.unwrap(result as { data: Profile | null; error: { message: string } | null });
  }

  async uploadAvatar(
    userId: string,
    buffer: Buffer,
    mimeType: string,
  ): Promise<string> {
    if (!ALLOWED_AVATAR_TYPES.has(mimeType)) {
      throw new InternalServerErrorException(`Unsupported avatar MIME type: ${mimeType}`);
    }
    const ext = MIME_TO_EXT[mimeType] ?? 'jpg';
    const path = `${userId}/avatar.${ext}`;

    const { error } = await this.db.storage
      .from('avatars')
      .upload(path, buffer, { contentType: mimeType, upsert: true });

    if (error) {
      throw new InternalServerErrorException(`Avatar upload failed: ${error.message}`);
    }

    const { data } = this.db.storage.from('avatars').getPublicUrl(path);
    return data.publicUrl;
  }
}
