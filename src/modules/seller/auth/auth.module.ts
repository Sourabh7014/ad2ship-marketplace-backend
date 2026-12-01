import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { JWT_ISSUER, SELLER_JWT_AUDIENCE } from '@/common/auth/jwt.constants';
import { SellerAuthController } from './auth.controller';
import { SellerAuthService } from './auth.service';
import { SellerJwtAuthGuard } from './jwt-auth.guard';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'seller-jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // No fallback: a missing JWT_SECRET must stop the app, never fall back to a known string.
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: (config.get<string>('JWT_EXPIRES_IN') || '7d') as never,
          audience: SELLER_JWT_AUDIENCE,
          issuer: JWT_ISSUER,
        },
      }),
    }),
  ],
  controllers: [SellerAuthController],
  providers: [SellerAuthService, JwtStrategy, SellerJwtAuthGuard],
  exports: [SellerAuthService, SellerJwtAuthGuard],
})
export class SellerAuthModule {}
