import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiForm, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import {
  AddToCartDto,
  AddToWishlistDto,
  WishlistQueryDto,
} from './dto/shopping.dto';
import {
  CartResource,
  WishlistItemResource,
  WishlistRefResource,
} from './shopping.resource';
import { UserWishlistService } from './wishlist.service';

/**
 * The shopper's wishlist. Every route needs the bearer token.
 * `:ref` is the product id (what the heart icon knows) or the wishlist item id.
 */
@ApiTags('User / Wishlist')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('wishlist')
export class UserWishlistController {
  constructor(private readonly wishlist: UserWishlistService) {}

  /** ?page &limit (default 20) — `data.items` with paging, newest first. */
  @ApiOperation({ summary: 'Get the wishlist' })
  @ApiResult(WishlistItemResource, { page: 'items' })
  @Get()
  @SuccessMessage('WISHLIST_LOADED')
  async list(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Query() query: WishlistQueryDto,
  ) {
    const { data, meta } = await this.wishlist.list(customer.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(WishlistItemResource.collection(data), meta, 'items')
      .build();
  }

  /** `data.productIds`: every wishlisted product, to fill heart icons on a product grid. */
  @ApiOperation({ summary: 'List saved product IDs' })
  @ApiResult(String, { list: true, key: 'productIds' })
  @Get('product-ids')
  @SuccessMessage('WISHLIST_PRODUCT_IDS_LOADED')
  async productIds(@CurrentUser() customer: AuthenticatedCustomer) {
    const productIds = await this.wishlist.productIds(customer.id);
    return ResponseBuilder.success({ productIds });
  }

  /** { productId } — adding a product that is already there answers with the saved item. */
  @ApiOperation({ summary: 'Save a product' })
  @ApiForm()
  @ApiResult(WishlistItemResource)
  @Post()
  @UseInterceptors(NoFilesInterceptor())
  async add(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: AddToWishlistDto,
  ) {
    const { message, data } = await this.wishlist.add(
      customer.id,
      dto.productId,
    );
    return ResponseBuilder.success(
      WishlistItemResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Remove a saved product' })
  @ApiResult(WishlistRefResource)
  @Delete(':ref')
  @SuccessMessage('WISHLIST_REMOVED')
  async remove(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('ref') ref: string,
  ) {
    const row = await this.wishlist.remove(customer.id, parseId(ref));
    return ResponseBuilder.success(WishlistRefResource.transform(row));
  }

  /** { variantId | listingId, quantity? } — answers with the cart. */
  @ApiOperation({ summary: 'Move a saved product to the cart' })
  @ApiForm()
  @ApiResult(CartResource)
  @Post(':ref/move-to-cart')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('MOVED_TO_CART')
  async moveToCart(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('ref') ref: string,
    @Body() dto: AddToCartDto,
  ) {
    const cart = await this.wishlist.moveToCart(customer.id, parseId(ref), dto);
    return ResponseBuilder.success(CartResource.transform(cart));
  }
}
