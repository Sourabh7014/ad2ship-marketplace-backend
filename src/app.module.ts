import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { SellerAuthModule } from './modules/seller/auth/auth.module';
import { SellerKycModule } from './modules/seller/kyc/kyc.module';
import { SellerStoreModule } from './modules/seller/store/store.module';
import { TaxonomyModule } from './modules/seller/taxonomy/taxonomy.module';
import { UserModule } from './modules/user/user.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    SellerAuthModule,
    SellerKycModule,
    SellerStoreModule,
    TaxonomyModule,
    UserModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
