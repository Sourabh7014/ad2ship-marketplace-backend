import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiFileResponse } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { UserProductImageService } from './product-image.service';

/** No token needed, so an <img> tag in the app can load the image directly. */
@ApiTags('User / Products')
@Controller('products')
export class UserProductImageController {
  constructor(private readonly images: UserProductImageService) {}

  /** The image itself (`product.imageUrl` in cart and wishlist items points here). */
  @ApiOperation({ summary: 'Download a product image' })
  @ApiFileResponse()
  @Get(':id/media/:mediaId/file')
  @Header('Cache-Control', 'public, max-age=86400')
  file(@Param('id') id: string, @Param('mediaId') mediaId: string) {
    return this.images.file(parseId(id), parseId(mediaId, 'mediaId'));
  }
}
