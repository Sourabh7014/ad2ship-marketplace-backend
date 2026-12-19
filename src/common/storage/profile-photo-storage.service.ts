import { Injectable, Logger } from '@nestjs/common';
import { Readable } from 'node:stream';
import { AppError } from '@/common/messages/app-error';
import { SniffedFileType, UploadedFileLike, sniffFileType } from './file-type';
import { R2StorageService } from './r2-storage.service';

export const MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;

const PHOTO_MIME: Partial<Record<SniffedFileType['ext'], string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Indian time is UTC + 5:30 all year (no daylight saving). */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Indian date and time to the millisecond, safe in a file name: "2026-12-10_16-35-12-123". */
export function photoTimestamp(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS)
    .toISOString() // 2026-12-10T16:35:12.123Z
    .slice(0, 23)
    .replace('T', '_')
    .replace(/[:.]/g, '-');
}

/**
 * Customer profile photos, in the private Cloudflare R2 bucket (R2StorageService).
 * Keys look like "users/photo/<userId>_<IST date>_<time>.<ext>", e.g.
 * "users/photo/0193…_2026-12-10_16-35-12-123.png". Nothing is served publicly: a customer's
 * own photo is streamed by GET /user/profile/me/photo, with their token.
 */
@Injectable()
export class ProfilePhotoStorageService {
  private readonly logger = new Logger(ProfilePhotoStorageService.name);

  constructor(private readonly r2: R2StorageService) {}

  /** JPG, PNG or WEBP (checked from the file's bytes), up to 5 MB. Returns the new key. */
  async save(
    userId: string,
    file: UploadedFileLike | undefined,
    now: Date = new Date(),
  ): Promise<string> {
    if (!file?.buffer?.length)
      throw new AppError('FILE_REQUIRED', { field: 'file' });
    if (file.size > MAX_PROFILE_PHOTO_BYTES)
      throw new AppError('FILE_TOO_LARGE', { field: 'file' });
    const type = sniffFileType(file.buffer.subarray(0, 16));
    const mime = type && PHOTO_MIME[type.ext];
    if (!type || !mime)
      throw new AppError('PHOTO_TYPE_NOT_ALLOWED', { field: 'file' });

    const key = `users/photo/${userId}_${photoTimestamp(now)}.${type.ext}`;
    await this.r2.put(key, file.buffer, mime);
    return key;
  }

  async open(key: string): Promise<{ stream: Readable; mime: string }> {
    const object = await this.r2.get(key);
    if (!object) throw new AppError('PHOTO_NOT_FOUND');
    const ext = key.split('.').pop() as SniffedFileType['ext'];
    return {
      stream: object.stream,
      mime: PHOTO_MIME[ext] ?? 'application/octet-stream',
    };
  }

  /** Best effort: the new photo is already saved, so a failed clean-up is only logged. */
  async remove(key: string): Promise<void> {
    try {
      await this.r2.delete(key);
    } catch (err) {
      this.logger.warn(
        `Could not delete old profile photo ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
