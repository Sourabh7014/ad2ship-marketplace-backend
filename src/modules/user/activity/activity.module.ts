import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { UserAuthModule } from '../auth/auth.module';
import { UserShoppingModule } from '../shopping/shopping.module';
import { UserActivityController } from './activity.controller';
import { ProductViewService } from './product-view.service';
import { RecommendationService } from './recommendation.service';

/**
 * Product page views a minute from one account or IP address. High, because many phones can share
 * one address of a mobile network; a view above it is simply not counted.
 */
const VIEWS_PER_MINUTE = 300;

/** Product page views, /user/recently-viewed and /user/recommendations. */
@Module({
  imports: [
    UserAuthModule,
    UserShoppingModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: VIEWS_PER_MINUTE }]),
  ],
  controllers: [UserActivityController],
  providers: [ProductViewService, RecommendationService],
})
export class UserActivityModule {}
