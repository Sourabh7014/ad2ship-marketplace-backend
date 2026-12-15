import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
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
import { UserCartService } from './cart.service';
import { AddToCartDto, UpdateCartItemDto } from './dto/shopping.dto';
import { CartCountResource, CartResource } from './shopping.resource';
import { UserWishlistService } from './wishlist.service';

/**
 * The shopper's cart. Every route needs the bearer token, and every change answers with the
 * whole cart (items with their current price and stock status, plus the summary).
 */
@ApiTags('User / Cart')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('cart')
export class UserCartController {
  constructor(
    private readonly cart: UserCartService,
    private readonly wishlist: UserWishlistService,
  ) {}

  @ApiOperation({ summary: 'Get the cart and current totals' })
  @ApiResult(CartResource)
  @Get()
  @SuccessMessage('CART_LOADED')
  async view(@CurrentUser() customer: AuthenticatedCustomer) {
    const cart = await this.cart.view(customer.id);
    return ResponseBuilder.success(CartResource.transform(cart));
  }

  /** For the cart badge. */
  @ApiOperation({ summary: 'Get cart badge counts' })
  @ApiResult(CartCountResource)
  @Get('count')
  @SuccessMessage('CART_COUNT_LOADED')
  async count(@CurrentUser() customer: AuthenticatedCustomer) {
    const count = await this.cart.count(customer.id);
    return ResponseBuilder.success(CartCountResource.transform(count));
  }

  /** { listingId | variantId, quantity? } — adding an item already in the cart raises its quantity. */
  @ApiOperation({ summary: 'Add a listing or size to the cart' })
  @ApiForm()
  @ApiResult(CartResource)
  @Post('items')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CART_ITEM_ADDED')
  async add(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: AddToCartDto,
  ) {
    const cart = await this.cart.add(customer.id, dto);
    return ResponseBuilder.success(CartResource.transform(cart));
  }

  /** { quantity } */
  @ApiOperation({ summary: 'Set the item quantity' })
  @ApiForm()
  @ApiResult(CartResource)
  @Patch('items/:id')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CART_ITEM_UPDATED')
  async update(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    const cart = await this.cart.setQuantity(
      customer.id,
      parseId(id),
      dto.quantity,
    );
    return ResponseBuilder.success(CartResource.transform(cart));
  }

  @ApiOperation({ summary: 'Remove a cart item' })
  @ApiResult(CartResource)
  @Delete('items/:id')
  @SuccessMessage('CART_ITEM_REMOVED')
  async remove(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const cart = await this.cart.remove(customer.id, parseId(id));
    return ResponseBuilder.success(CartResource.transform(cart));
  }

  /** Takes the item out of the cart and saves its product in the wishlist. */
  @ApiOperation({ summary: 'Save a cart item to the wishlist' })
  @ApiResult(CartResource)
  @Post('items/:id/move-to-wishlist')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('MOVED_TO_WISHLIST')
  async moveToWishlist(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const cart = await this.wishlist.moveFromCart(customer.id, parseId(id));
    return ResponseBuilder.success(CartResource.transform(cart));
  }

  @ApiOperation({ summary: 'Clear the cart' })
  @ApiResult(CartResource)
  @Delete()
  @SuccessMessage('CART_CLEARED')
  async clear(@CurrentUser() customer: AuthenticatedCustomer) {
    const cart = await this.cart.clear(customer.id);
    return ResponseBuilder.success(CartResource.transform(cart));
  }
}
