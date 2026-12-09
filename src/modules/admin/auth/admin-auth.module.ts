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
import { UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import {
  ADMIN_JWT_AUDIENCE,
  AuthenticatedAdminUser,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { EmailField, PasswordField } from '@/common/validation/fields';
import { AdminProfileResource } from './admin-auth.resource';
import { AdminJwtAuthGuard, AdminJwtStrategy } from './admin-jwt.strategy';
import { adminInclude, toAdminPrincipal } from './admin-principal';

export class AdminLoginDto {
  @EmailField()
  email!: string;

  @PasswordField('Password')
  password!: string;
}

@Injectable()
export class AdminAuthService {
  private readonly dummyHash = bcrypt.hashSync(randomUUID(), 12);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: AdminLoginDto) {
    const admin = await this.prisma.admin.findUnique({
      where: { email: dto.email },
      include: adminInclude,
    });
    const ok = await bcrypt.compare(
      dto.password,
      admin?.password ?? this.dummyHash,
    );
    // Same answer for "no such admin" and "wrong password" — never reveal which emails exist.
    if (!admin || !ok || admin.softDelete || admin.deletedAt)
      throw new AppError('INVALID_CREDENTIALS');
    if (admin.status !== UserStatus.ACTIVE)
      throw new AppError('ACCOUNT_INACTIVE');

    await this.prisma.admin.update({
      where: { id: admin.id },
      data: { lastLogin: new Date() },
    });
    return {
      token: this.jwt.sign({ sub: admin.id, email: admin.email }),
      admin: toAdminPrincipal(admin),
    };
  }
}

@Controller('auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  /** The admin in `data`, the JWT in `auth_token`. */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_IN')
  async login(@Body() dto: AdminLoginDto) {
    const { token, admin } = await this.auth.login(dto);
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
  providers: [AdminAuthService, AdminJwtStrategy, AdminJwtAuthGuard],
  exports: [AdminJwtAuthGuard],
})
export class AdminAuthModule {}
