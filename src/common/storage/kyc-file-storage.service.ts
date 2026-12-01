import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream, ReadStream } from 'node:fs';
import { mkdir, open, stat, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { AppError } from '@/common/messages/app-error';

/** What multer hands us (memory storage). Kept local so we do not depend on @types/multer. */
export interface UploadedFileLike {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}

export interface StoredFileInfo {
  fileKey: string;
  fileMime: string;
  fileSizeBytes: number;
}

const MAX_KYC_FILE_BYTES = 5 * 1024 * 1024;

/** Detect the real file type from its first bytes — never trust the client's mimetype. */
function sniffFileType(head: Buffer): { ext: string; mime: string } | null {
  if (head.length >= 5 && head.subarray(0, 5).toString('latin1') === '%PDF-')
    return { ext: 'pdf', mime: 'application/pdf' };
  if (
    head.length >= 3 &&
    head[0] === 0xff &&
    head[1] === 0xd8 &&
    head[2] === 0xff
  )
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (
    head.length >= 8 &&
    head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

/**
 * Private storage for KYC documents (local disk under UPLOAD_DIR; swap for S3 later).
 * Keys look like "sellers/<sellerId>/kyc/<uuid>.<ext>" and are never served publicly —
 * only the admin review API streams them, after a permission check.
 */
@Injectable()
export class KycFileStorageService {
  private readonly root: string;

  constructor(config: ConfigService) {
    this.root = path.resolve(config.get<string>('UPLOAD_DIR') || 'uploads');
  }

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

    const fileKey = `sellers/${sellerId}/kyc/${randomUUID()}.${type.ext}`;
    const absolute = this.resolve(fileKey);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, file.buffer, { flag: 'wx' });
    return { fileKey, fileMime: type.mime, fileSizeBytes: file.size };
  }

  /**
   * A seller may only attach files uploaded into its own KYC folder.
   * Returns the real type + size read from disk (client-sent values are ignored).
   */
  async inspectOwnedKycFile(
    sellerId: string,
    fileKey: string,
  ): Promise<StoredFileInfo> {
    const prefix = `sellers/${sellerId}/kyc/`;
    if (
      !fileKey.startsWith(prefix) ||
      !/^[A-Za-z0-9/_.-]+$/.test(fileKey) ||
      fileKey.includes('..')
    ) {
      throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });
    }
    const absolute = this.resolve(fileKey);
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile())
      throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });

    const handle = await open(absolute, 'r');
    try {
      const head = Buffer.alloc(16);
      await handle.read(head, 0, 16, 0);
      const type = sniffFileType(head);
      if (!type)
        throw new AppError('FILE_TYPE_NOT_ALLOWED', { field: 'fileKey' });
      return { fileKey, fileMime: type.mime, fileSizeBytes: info.size };
    } finally {
      await handle.close();
    }
  }

  async openForRead(fileKey: string): Promise<ReadStream> {
    const absolute = this.resolve(fileKey);
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile()) throw new AppError('DOCUMENT_NOT_FOUND');
    return createReadStream(absolute);
  }

  private resolve(fileKey: string): string {
    const absolute = path.resolve(this.root, fileKey);
    if (!absolute.startsWith(this.root + path.sep))
      throw new AppError('FILE_NOT_FOUND', { field: 'fileKey' });
    return absolute;
  }
}
