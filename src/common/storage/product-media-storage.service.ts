import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { AppError } from '@/common/messages/app-error';
import { SniffedFileType, UploadedFileLike, sniffFileType } from './file-type';
import { R2StorageService } from './r2-storage.service';

export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME: Partial<Record<SniffedFileType['ext'], string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export interface StoredProductImage {
  fileKey: string;
  fileMime: string;
  fileSizeBytes: number;
}

/**
 * Product images in the private Cloudflare R2 bucket. Keys look like
 * "catalog/<sellerId>/<uuid>.<ext>": the seller id in the key is how we check that a seller
 * attaches only images it uploaded itself.
 */
@Injectable()
export class ProductMediaStorageService {
  private readonly logger = new Logger(ProductMediaStorageService.name);

  constructor(private readonly r2: R2StorageService) {}

  /** JPG, PNG or WEBP (checked from the file's bytes), up to 5 MB. */
  async save(
    sellerId: string,
    file: UploadedFileLike | undefined,
  ): Promise<StoredProductImage> {
    if (!file?.buffer?.length)
      throw new AppError('FILE_REQUIRED', { field: 'file' });
    if (file.size > MAX_PRODUCT_IMAGE_BYTES)
      throw new AppError('FILE_TOO_LARGE', { field: 'file' });
    const type = sniffFileType(file.buffer.subarray(0, 16));
    const mime = type && IMAGE_MIME[type.ext];
    if (!type || !mime)
      throw new AppError('PHOTO_TYPE_NOT_ALLOWED', { field: 'file' });

    const fileKey = `${this.prefix(sellerId)}${randomUUID()}.${type.ext}`;
    await this.r2.put(fileKey, file.buffer, mime);
    return { fileKey, fileMime: mime, fileSizeBytes: file.size };
  }

  /** The key must be in this seller's folder and the image must exist in the bucket. */
  async assertOwned(sellerId: string, fileKey: string): Promise<void> {
    const valid =
      fileKey.startsWith(this.prefix(sellerId)) &&
      /^[A-Za-z0-9/_.-]+$/.test(fileKey) &&
      !fileKey.includes('..');
    if (!valid || !(await this.r2.head(fileKey)))
      throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });
  }

  async open(fileKey: string): Promise<{ stream: Readable; mime: string }> {
    const object = await this.r2.get(fileKey);
    if (!object) throw new AppError('MEDIA_NOT_FOUND');
    const ext = fileKey.split('.').pop() as SniffedFileType['ext'];
    return {
      stream: object.stream,
      mime: IMAGE_MIME[ext] ?? 'application/octet-stream',
    };
  }

  /** Best effort: the row is already gone, so a failed clean-up is only logged. */
  async remove(fileKey: string): Promise<void> {
    try {
      await this.r2.delete(fileKey);
    } catch (err) {
      this.logger.warn(
        `Could not delete product image ${fileKey}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private prefix(sellerId: string): string {
    return `catalog/${sellerId.toLowerCase()}/`;
  }
}
