import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ProductListQueryDto } from './dto/shopping.dto';
import { UserProductService } from './product.service';
import {
  ProductDetailResource,
  ProductTileResource,
} from './shopping.resource';

/**
 * The product catalogue. No token needed, so the app can show products before login; fill the
 * heart icons from GET /user/wishlist/product-ids once the shopper has signed in.
 */
@ApiTags('User / Products')
@Controller('products')
export class UserProductController {
  constructor(private readonly products: UserProductService) {}

  /**
   * ?q &categoryId &gender &brandId &size &colour &minPrice &maxPrice &minDiscount
   * &sort (NEWEST | PRICE_ASC | PRICE_DESC | DISCOUNT) &page &limit (default 20)
   * — `data.products` with paging. Lists take `a,b` or a repeated parameter.
   */
  @ApiOperation({ summary: 'Search and filter products' })
  @ApiResult(ProductTileResource, { page: 'products' })
  @Get()
  @SuccessMessage('PRODUCTS_LOADED')
  async list(@Query() query: ProductListQueryDto) {
    const { data, meta } = await this.products.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }

  /** The product page: images, sizes with their offer, details, size chart, other colours. */
  @ApiOperation({ summary: 'Get product details and available offers' })
  @ApiResult(ProductDetailResource)
  @Get(':id')
  @SuccessMessage('PRODUCT_LOADED')
  async detail(@Param('id') id: string) {
    const product = await this.products.detail(parseId(id));
    return ResponseBuilder.success(ProductDetailResource.transform(product));
  }
}
