import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CommonModule } from './common/common.module';
import { DatabaseModule } from './database/database.module';
import { SellerAuthModule } from './modules/seller/auth/auth.module';
import { SellerKycModule } from './modules/seller/kyc/kyc.module';
import { AdminAuthModule } from './modules/admin/auth/admin-auth.module';
import { AdminSellerReviewModule } from './modules/admin/seller-review/seller-review.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    CommonModule,
    SellerAuthModule,
    SellerKycModule,
    AdminAuthModule,
    AdminSellerReviewModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
