import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { OtpChannel, OtpPurpose, Prisma, UserStatus } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import {
  ADMIN_JWT_AUDIENCE,
  AuthenticatedAdminUser,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { normalizeIndianMobile } from '@/common/utils/india';
import {
  MessageResult,
  ResponseBuilder,
} from '@/common/utils/response-builder';
import { OtpField, TextField } from '@/common/validation/fields';
import { OtpSender } from '@/modules/user/auth/otp-sender.service';
import {
  OTP_TTL_SECONDS,
  OtpTarget,
  UserOtpService,
} from '@/modules/user/auth/otp.service';
import {
  AdminOtpSentResource,
  AdminProfileResource,
} from './admin-auth.resource';
import { AdminJwtAuthGuard, AdminJwtStrategy } from './admin-jwt.strategy';
import { adminInclude, toAdminPrincipal } from './admin-principal';

/** Admin codes live apart from customer codes in the otps table ("admin:<destination>"). */
export const ADMIN_OTP_NAMESPACE = 'admin';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class AdminSendOtpDto {
  /**
   * The admin's email address or mobile number ("+91 98765 43210", "09876543210" and
   * "9876543210" all work). 150 characters at most: the otps.destination column also holds the
   * "admin:" prefix.
   */
  @TextField('Email or mobile number', 150)
  identifier!: string;
}

export class AdminVerifyOtpDto extends AdminSendOtpDto {
  @OtpField()
  otp!: string;
}

/** What the admin typed, understood as an email address or a 10-digit Indian mobile number. */
export type AdminIdentifier =
  { kind: 'EMAIL'; email: string } | { kind: 'PHONE'; phone: string };

export function parseAdminIdentifier(raw: string): AdminIdentifier {
  const text = raw.trim();
  if (text.includes('@')) {
    const email = text.toLowerCase();
    if (!EMAIL_REGEX.test(email))
      throw new AppError('ADMIN_IDENTIFIER_INVALID', { field: 'identifier' });
    return { kind: 'EMAIL', email };
  }
  const phone = normalizeIndianMobile(text);
  if (!phone)
    throw new AppError('ADMIN_IDENTIFIER_INVALID', { field: 'identifier' });
  return { kind: 'PHONE', phone };
}

export interface AdminOtpSent {
  channel: OtpChannel;
  destination: string;
  expiresInSeconds: number;
}

/**
 * Admin-panel login by OTP: the admin types an email address or mobile number, gets a code by
 * email / SMS, and exchanges it for a token. The OTP rules (10-minute expiry, 5 wrong tries,
 * 5 codes per 15 minutes, newest code only) are UserOtpService's.
 * Never reveals whether an admin exists: send-otp answers the same either way, and only real
 * admins get a code, so verify-otp fails for anyone else.
 */
@Injectable()
export class AdminAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly otp: UserOtpService,
  ) {}

  async sendOtp(dto: AdminSendOtpDto): Promise<MessageResult<AdminOtpSent>> {
    const id = parseAdminIdentifier(dto.identifier);
    const admin = await this.findAdmin(id);
    const channel = id.kind === 'EMAIL' ? OtpChannel.EMAIL : OtpChannel.SMS;
    if (admin) await this.otp.issue(channel, this.otpTarget(id));

    const destination = id.kind === 'EMAIL' ? id.email : `+91 ${id.phone}`;
    return {
      message: successText('ADMIN_OTP_SENT', { destination }),
      data: { channel, destination, expiresInSeconds: OTP_TTL_SECONDS },
    };
  }

  /** Checks the code first; only then says whether the account is inactive. */
  async verifyOtp(dto: AdminVerifyOtpDto) {
    const id = parseAdminIdentifier(dto.identifier);
    await this.otp.verify(this.otpTarget(id), dto.otp);

    const admin = await this.findAdmin(id);
    if (!admin) throw new AppError('OTP_INVALID', { field: 'otp' });
    if (admin.status !== UserStatus.ACTIVE)
      throw new AppError('ACCOUNT_INACTIVE');

    // The code proves the admin owns this email / number.
    const now = new Date();
    const data: Prisma.AdminUpdateInput = { lastLogin: now };
    if (id.kind === 'EMAIL' && !admin.isEmailVerified)
      Object.assign(data, { isEmailVerified: true, isEmailVerifiedAt: now });
    if (id.kind === 'PHONE' && !admin.isMobileVerified)
      Object.assign(data, { isMobileVerified: true, isMobileVerifiedAt: now });
    await this.prisma.admin.update({ where: { id: admin.id }, data });

    return {
      token: this.jwt.sign({ sub: admin.id, email: admin.email }),
      admin: toAdminPrincipal(admin),
    };
  }

  /** A not-deleted admin with this email, or with this mobile (stored as 10 digits, or with 91 / +91). */
  private findAdmin(id: AdminIdentifier) {
    return this.prisma.admin.findFirst({
      where: {
        softDelete: false,
        deletedAt: null,
        ...(id.kind === 'EMAIL'
          ? { email: id.email }
          : { mobile: { in: [id.phone, `91${id.phone}`, `+91${id.phone}`] } }),
      },
      include: adminInclude,
    });
  }

  private otpTarget(id: AdminIdentifier): OtpTarget {
    return {
      destination: id.kind === 'EMAIL' ? id.email : id.phone,
      purpose: OtpPurpose.LOGIN,
      namespace: ADMIN_OTP_NAMESPACE,
    };
  }
}

/**
 * Admin login: POST auth/send-otp → POST auth/verify-otp → token. There is no password login;
 * the admins.password column stays (the schema requires it) but is not used to log in.
 */
@Controller('auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  /** { identifier: email or mobile }. resend-otp is the same call. */
  @Post(['send-otp', 'resend-otp'])
  @HttpCode(HttpStatus.OK)
  async sendOtp(@Body() dto: AdminSendOtpDto) {
    const { message, data } = await this.auth.sendOtp(dto);
    return ResponseBuilder.success(
      AdminOtpSentResource.transform(data),
      message,
    );
  }

  /** { identifier, otp } — the admin in `data`, the JWT in `auth_token`. */
  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_IN')
  async verifyOtp(@Body() dto: AdminVerifyOtpDto) {
    const { token, admin } = await this.auth.verifyOtp(dto);
    return ResponseBuilder.asSuccess()
      .withData(AdminProfileResource.transform(admin))
      .with('auth_token', token)
      .build();
  }

  @UseGuards(AdminJwtAuthGuard)
  @Get('me')
  @SuccessMessage('ADMIN_ACCOUNT_LOADED')
  me(@CurrentUser() admin: AuthenticatedAdminUser) {
    return ResponseBuilder.success(AdminProfileResource.transform(admin));
  }
}

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: (config.get<string>('ADMIN_JWT_EXPIRES_IN') ||
            '12h') as never,
          audience: ADMIN_JWT_AUDIENCE,
          issuer: JWT_ISSUER,
        },
      }),
    }),
  ],
  controllers: [AdminAuthController],
  providers: [
    AdminAuthService,
    AdminJwtStrategy,
    AdminJwtAuthGuard,
    OtpSender,
    UserOtpService,
  ],
  exports: [AdminJwtAuthGuard],
})
export class AdminAuthModule {}
