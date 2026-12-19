import { Module } from '@nestjs/common';
import { UserAuthModule } from '../auth/auth.module';
import { UserCartController } from './cart.controller';
import { UserCartService } from './cart.service';
import { UserProductImageController } from './product-image.controller';
import { UserProductImageService } from './product-image.service';
import { UserProductController } from './product.controller';
import { UserProductService } from './product.service';
import { UserWishlistController } from './wishlist.controller';
import { UserWishlistService } from './wishlist.service';

/**
 * Shopping: the product list and page (/user/products, no token), cart (/user/cart), wishlist
 * (/user/wishlist) and product images (/user/products/:id/media/:mediaId/file).
 */
@Module({
  imports: [UserAuthModule],
  controllers: [
    UserProductController,
    UserCartController,
    UserWishlistController,
    UserProductImageController,
  ],
  providers: [
    UserProductService,
    UserCartService,
    UserWishlistService,
    UserProductImageService,
  ],
  exports: [UserCartService, UserWishlistService, UserProductService],
})
export class UserShoppingModule {}
