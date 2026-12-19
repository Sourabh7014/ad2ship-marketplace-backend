import { Injectable, StreamableFile } from '@nestjs/common';
import { HomeVersionStatus, MediaAsset, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';
import { UploadedFileLike, sniffFileType } from '@/common/storage/file-type';
import { R2StorageService } from '@/common/storage/r2-storage.service';
import { PrismaService } from '@/database/prisma.service';
import { imageSize } from './image-size';

export const MAX_HOME_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Homepage pictures in the private R2 bucket ("homepage/<uuid>.<ext>"). A picture is never
 * replaced, so its URL can be cached for good.
 */
@Injectable()
export class HomeMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2StorageService,
  ) {}

  /** JPG, PNG or WEBP (checked from the file's bytes), up to 5 MB. */
  async upload(
    adminId: string,
    file: UploadedFileLike | undefined,
  ): Promise<MediaAsset> {
    if (!file?.buffer?.length)
      throw new AppError('FILE_REQUIRED', { field: 'file' });
    if (file.size > MAX_HOME_IMAGE_BYTES)
      throw new AppError('FILE_TOO_LARGE', { field: 'file' });
    const type = sniffFileType(file.buffer.subarray(0, 16));
    if (!type || type.ext === 'pdf')
      throw new AppError('PHOTO_TYPE_NOT_ALLOWED', { field: 'file' });
    const size = imageSize(file.buffer);
    if (!size) throw new AppError('IMAGE_UNREADABLE', { field: 'file' });

    const fileKey = `homepage/${randomUUID()}.${type.ext}`;
    await this.r2.put(fileKey, file.buffer, type.mime);
    return this.prisma.mediaAsset.create({
      data: {
        fileKey,
        mimeType: type.mime,
        sizeBytes: file.size,
        ...size,
        createdById: adminId,
      },
    });
  }

  /** For admins: any picture, also one only a draft uses. */
  file(id: string): Promise<StreamableFile> {
    return this.stream({ id });
  }

  /** For shoppers: only pictures of a homepage that is or was live, or of a collection. */
  publicFile(id: string, now = new Date()): Promise<StreamableFile> {
    const released: Prisma.HomeSectionWhereInput = {
      version: {
        status: { not: HomeVersionStatus.DRAFT },
        publishAt: { lte: now },
      },
    };
    const onReleased = { some: { homeItems: { some: { section: released } } } };
    return this.stream({
      id,
      OR: [
        { homeItems: { some: { section: released } } },
        { banners: onReleased },
        { mobileBanners: onReleased },
        { collections: { some: { isActive: true } } },
      ],
    });
  }

  private async stream(
    where: Prisma.MediaAssetWhereInput,
  ): Promise<StreamableFile> {
    const asset = await this.prisma.mediaAsset.findFirst({ where });
    const object = asset && (await this.r2.get(asset.fileKey));
    if (!object) throw new AppError('MEDIA_NOT_FOUND');
    return new StreamableFile(object.stream, {
      type: asset.mimeType,
      disposition: 'inline',
    });
  }
}
