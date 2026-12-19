import { Injectable, StreamableFile } from '@nestjs/common';
import { MediaType } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { ProductMediaStorageService } from '@/common/storage/product-media-storage.service';
import { PrismaService } from '@/database/prisma.service';

/**
 * Product images for the shopper app (`imageUrl` in cart and wishlist items). Images of a product
 * that is no longer live still load, so such an item can be shown greyed out; a deleted product's
 * images do not. Product ids are random UUIDs, so draft products cannot be guessed.
 */
@Injectable()
export class UserProductImageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ProductMediaStorageService,
  ) {}

  async file(productId: string, mediaId: string): Promise<StreamableFile> {
    const media = await this.prisma.productMedia.findFirst({
      where: {
        id: mediaId,
        catalogProductId: productId,
        mediaType: MediaType.IMAGE,
        catalogProduct: { deletedAt: null },
      },
      select: { fileKey: true },
    });
    if (!media) throw new AppError('MEDIA_NOT_FOUND');
    const { stream, mime } = await this.storage.open(media.fileKey);
    return new StreamableFile(stream, { type: mime, disposition: 'inline' });
  }
}
