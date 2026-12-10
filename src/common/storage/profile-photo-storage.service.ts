import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream, ReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { AppError } from '@/common/messages/app-error';
import { SniffedFileType, UploadedFileLike, sniffFileType } from './file-type';

export const MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;

const PHOTO_MIME: Partial<Record<SniffedFileType['ext'], string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Customer profile photos, in the private upload folder (UPLOAD_DIR) like KYC files.
 * Keys look like "users/<userId>/photo/<uuid>.<ext>". Nothing is served publicly: a customer's
 * own photo is streamed by GET /user/profile/me/photo, with their token.
 */
@Injectable()
export class ProfilePhotoStorageService {
  private readonly root: string;

  constructor(config: ConfigService) {
    this.root = path.resolve(config.get<string>('UPLOAD_DIR') || 'uploads');
  }

  /** JPG, PNG or WEBP (checked from the file's bytes), up to 5 MB. Returns the new key. */
  async save(
    userId: string,
    file: UploadedFileLike | undefined,
  ): Promise<string> {
    if (!file?.buffer?.length)
      throw new AppError('FILE_REQUIRED', { field: 'file' });
    if (file.size > MAX_PROFILE_PHOTO_BYTES)
      throw new AppError('FILE_TOO_LARGE', { field: 'file' });
    const type = sniffFileType(file.buffer.subarray(0, 16));
    if (!type || !PHOTO_MIME[type.ext])
      throw new AppError('PHOTO_TYPE_NOT_ALLOWED', { field: 'file' });

    const key = `users/${userId}/photo/${randomUUID()}.${type.ext}`;
    const absolute = this.resolve(key);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, file.buffer, { flag: 'wx' });
    return key;
  }

  async open(key: string): Promise<{ stream: ReadStream; mime: string }> {
    const absolute = this.resolve(key);
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile()) throw new AppError('PHOTO_NOT_FOUND');
    const ext = path.extname(key).slice(1) as SniffedFileType['ext'];
    return {
      stream: createReadStream(absolute),
      mime: PHOTO_MIME[ext] ?? 'application/octet-stream',
    };
  }

  /** Best effort: a photo that is already gone is not an error. */
  async remove(key: string): Promise<void> {
    try {
      await unlink(this.resolve(key));
    } catch {
      // already removed, or never written
    }
  }

  private resolve(key: string): string {
    const absolute = path.resolve(this.root, key);
    if (!absolute.startsWith(this.root + path.sep))
      throw new AppError('PHOTO_NOT_FOUND');
    return absolute;
  }
}
