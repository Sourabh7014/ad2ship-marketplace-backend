import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { CUSTOMER_JWT_AUDIENCE, JWT_ISSUER } from '@/common/auth/jwt.constants';
import { UserAuthController } from './auth.controller';
import { UserAuthService } from './auth.service';
import { UserContactService } from './contact.service';
import { UserJwtAuthGuard } from './guards/user-jwt-auth.guard';
import { OtpSender } from './otp-sender.service';
import { UserOtpService } from './otp.service';
import { UserJwtStrategy } from './strategies/user-jwt.strategy';
import { UserSessionService } from './user-session.service';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // No fallback: a missing JWT_SECRET must stop the app.
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          // Long-lived app login; logout / account deletion revoke it server-side.
          expiresIn: (config.get<string>('CUSTOMER_JWT_EXPIRES_IN') ||
            '365d') as never,
          audience: CUSTOMER_JWT_AUDIENCE,
          issuer: JWT_ISSUER,
        },
      }),
    }),
  ],
  controllers: [UserAuthController],
  providers: [
    UserAuthService,
    UserContactService,
    OtpSender,
    UserOtpService,
    UserSessionService,
    UserJwtStrategy,
    UserJwtAuthGuard,
  ],
  exports: [UserJwtAuthGuard],
})
export class UserAuthModule {}
