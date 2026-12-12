import { Injectable, StreamableFile } from '@nestjs/common';
import { CatalogStatus, MediaType, Prisma, ProductMedia } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { UploadedFileLike } from '@/common/storage/file-type';
import { ProductMediaStorageService } from '@/common/storage/product-media-storage.service';
import { SellerActor } from '../seller-access';
import { AddProductMediaDto } from './dto/media.dto';
import { ProductsService } from './products.service';

export const MAX_PRODUCT_IMAGES = 10;

type Tx = Prisma.TransactionClient;

const mediaOrder = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
] satisfies Prisma.ProductMediaOrderByWithRelationInput[];

/**
 * Product images (they belong to the style / colour, not to a size). Positions are kept
 * 0…n-1 after every change, so sortOrder 0 is always the main image.
 */
@Injectable()
export class ProductMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly storage: ProductMediaStorageService,
  ) {}

  upload(actor: SellerActor, file: UploadedFileLike | undefined) {
    return this.storage.save(actor.sellerId, file);
  }

  async add(actor: SellerActor, productId: string, dto: AddProductMediaDto) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    this.products.assertEditable(product);
    await this.storage.assertOwned(actor.sellerId, dto.fileKey);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productMedia.findMany({
        where: { catalogProductId: productId },
        orderBy: mediaOrder,
      });
      if (existing.some((m) => m.fileKey === dto.fileKey))
        throw new AppError('MEDIA_ALREADY_ADDED', { field: 'fileKey' });
      if (existing.length >= MAX_PRODUCT_IMAGES)
        throw new AppError('MEDIA_LIMIT_REACHED', {
          params: { max: MAX_PRODUCT_IMAGES },
        });

      const position = Math.min(
        dto.sortOrder ?? existing.length,
        existing.length,
      );
      const created = await tx.productMedia.create({
        data: {
          catalogProductId: productId,
          mediaType: MediaType.IMAGE,
          fileKey: dto.fileKey,
          altText: dto.altText ?? null,
          sortOrder: position,
        },
      });
      const ordered = [...existing];
      ordered.splice(position, 0, created);
      await this.renumber(tx, ordered);
      return tx.productMedia.findMany({
        where: { catalogProductId: productId },
        orderBy: mediaOrder,
      });
    });
  }

  /** mediaIds = every image of the product, once each, in the new order. */
  async reorder(actor: SellerActor, productId: string, mediaIds: string[]) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    this.products.assertEditable(product);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productMedia.findMany({
        where: { catalogProductId: productId },
      });
      const byId = new Map(existing.map((m) => [m.id, m]));
      const unique = new Set(mediaIds);
      if (
        unique.size !== mediaIds.length ||
        mediaIds.length !== existing.length ||
        mediaIds.some((id) => !byId.has(id))
      )
        throw new AppError('MEDIA_ORDER_INVALID', { field: 'mediaIds' });

      await this.renumber(
        tx,
        mediaIds.map((id) => byId.get(id)!),
      );
      return tx.productMedia.findMany({
        where: { catalogProductId: productId },
        orderBy: mediaOrder,
      });
    });
  }

  /** An active product keeps at least one image. */
  async remove(actor: SellerActor, productId: string, mediaId: string) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    this.products.assertEditable(product);

    const { removed, remaining } = await this.prisma.$transaction(
      async (tx) => {
        const media = await tx.productMedia.findFirst({
          where: { id: mediaId, catalogProductId: productId },
        });
        if (!media) throw new AppError('MEDIA_NOT_FOUND');
        if (product.catalogStatus === CatalogStatus.ACTIVE) {
          const otherImages = await tx.productMedia.count({
            where: {
              catalogProductId: productId,
              mediaType: MediaType.IMAGE,
              id: { not: media.id },
            },
          });
          if (!otherImages) throw new AppError('PRODUCT_NEEDS_IMAGE');
        }
        await tx.productMedia.delete({ where: { id: media.id } });
        const rest = await tx.productMedia.findMany({
          where: { catalogProductId: productId },
          orderBy: mediaOrder,
        });
        await this.renumber(tx, rest);
        return {
          removed: media,
          remaining: await tx.productMedia.findMany({
            where: { catalogProductId: productId },
            orderBy: mediaOrder,
          }),
        };
      },
    );

    // The same uploaded image may be used by another colour of this seller; keep it then.
    const stillUsed = await this.prisma.productMedia.count({
      where: { fileKey: removed.fileKey },
    });
    if (!stillUsed) await this.storage.remove(removed.fileKey);
    return remaining;
  }

  /** The image itself, for the seller panel (own products, or live ones it may list on). */
  async file(
    sellerId: string,
    productId: string,
    mediaId: string,
  ): Promise<StreamableFile> {
    await this.products.visibleProduct(sellerId, productId);
    return this.streamMedia(productId, mediaId);
  }

  /** Shared with the admin panel, which has its own access check. */
  async streamMedia(
    productId: string,
    mediaId: string,
  ): Promise<StreamableFile> {
    const media = await this.prisma.productMedia.findFirst({
      where: { id: mediaId, catalogProductId: productId },
    });
    if (!media) throw new AppError('MEDIA_NOT_FOUND');
    const { stream, mime } = await this.storage.open(media.fileKey);
    return new StreamableFile(stream, { type: mime, disposition: 'inline' });
  }

  private async renumber(tx: Tx, ordered: ProductMedia[]) {
    for (const [index, media] of ordered.entries()) {
      if (media.sortOrder !== index)
        await tx.productMedia.update({
          where: { id: media.id },
          data: { sortOrder: index },
        });
    }
  }
}
