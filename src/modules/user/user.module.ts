import { Module } from '@nestjs/common';
import { UserActivityModule } from './activity/activity.module';
import { UserAuthModule } from './auth/auth.module';
import { UserProfileModule } from './profile/profile.module';
import { UserAddressModule } from './address/address.module';
import { UserPaymentsModule } from './payments/payments.module';
import { UserShoppingModule } from './shopping/shopping.module';
import { UserSearchModule } from './search/search.module';
import { UserHomeModule } from './home/home.module';
import { UserCheckoutModule } from './checkout/checkout.module';
import { UserOffersModule } from './offers/offers.module';
import { UserOrdersModule } from './orders/orders.module';

/**
 * Every customer-app module. Their controllers are served under /user (see app.routes.ts),
 * so a controller only writes its own path: @Controller('addresses') → /user/addresses.
 * New user module? Add it here — nothing else to wire.
 */
export const USER_MODULES = [
  UserAuthModule,
  UserProfileModule,
  UserAddressModule,
  UserPaymentsModule,
  UserShoppingModule,
  UserSearchModule,
  UserActivityModule,
  UserHomeModule,
  UserCheckoutModule,
  UserOrdersModule,
  UserOffersModule,
];

@Module({
  imports: USER_MODULES,
  exports: USER_MODULES,
})
export class UserModule {}
