import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { AppError } from '@/common/messages/app-error';
import { SniffedFileType, UploadedFileLike, sniffFileType } from './file-type';
import { R2StorageService } from './r2-storage.service';

export type { UploadedFileLike } from './file-type';

export interface StoredFileInfo {
  fileKey: string;
  fileMime: string;
  fileSizeBytes: number;
}

export const MAX_KYC_FILE_BYTES = 5 * 1024 * 1024;

const KYC_MIME: Partial<Record<string, string>> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} satisfies Record<SniffedFileType['ext'], string>;

/** The folder of a seller's KYC and brand-proof files in the bucket. */
export function kycFolder(sellerId: string): string {
  return `sellers/${sellerId}/kyc/`;
}

/**
 * KYC and brand-proof documents, in the private Cloudflare R2 bucket (R2StorageService).
 * Keys look like "sellers/<sellerId>/kyc/<uuid>.<ext>": the same keys the old local-disk storage
 * used, so rows saved before the move still name the right object once its file is copied
 * (scripts/migrate-kyc-files-to-r2.ts). Nothing is served publicly: the seller's own preview and
 * the admin review APIs stream a file after a permission check.
 */
@Injectable()
export class KycFileStorageService {
  constructor(private readonly r2: R2StorageService) {}

  /** PDF, JPG, PNG or WEBP (checked from the file's bytes), up to 5 MB. */
  async saveKycDocument(
    sellerId: string,
    file: UploadedFileLike | undefined,
  ): Promise<StoredFileInfo> {
    if (!file?.buffer?.length)
      throw new AppError('FILE_REQUIRED', { field: 'file' });
    if (file.size > MAX_KYC_FILE_BYTES)
      throw new AppError('FILE_TOO_LARGE', { field: 'file' });
    const type = sniffFileType(file.buffer.subarray(0, 16));
    if (!type) throw new AppError('FILE_TYPE_NOT_ALLOWED', { field: 'file' });

    const fileKey = `${kycFolder(sellerId)}${randomUUID()}.${type.ext}`;
    await this.r2.put(fileKey, file.buffer, type.mime);
    return { fileKey, fileMime: type.mime, fileSizeBytes: file.size };
  }

  /**
   * A seller may only attach files uploaded into its own KYC folder. Only saveKycDocument writes
   * there, after checking the file's bytes, so the type comes from the key's extension and the
   * size from the bucket; client-sent values are ignored.
   */
  async inspectOwnedKycFile(
    sellerId: string,
    fileKey: string,
  ): Promise<StoredFileInfo> {
    if (
      !fileKey.startsWith(kycFolder(sellerId)) ||
      !/^[A-Za-z0-9/_.-]+$/.test(fileKey) ||
      fileKey.includes('..')
    ) {
      throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });
    }
    const object = await this.r2.head(fileKey);
    if (!object) throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });

    const mime = KYC_MIME[fileKey.split('.').pop() ?? ''];
    if (!mime || (object.contentType && object.contentType !== mime))
      throw new AppError('FILE_TYPE_NOT_ALLOWED', { field: 'fileKey' });
    return { fileKey, fileMime: mime, fileSizeBytes: object.size ?? 0 };
  }

  async openForRead(fileKey: string): Promise<Readable> {
    const object = await this.r2.get(fileKey);
    if (!object) throw new AppError('DOCUMENT_NOT_FOUND');
    return object.stream;
  }
}
