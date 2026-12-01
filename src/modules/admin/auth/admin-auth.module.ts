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
import { AccountType, UserStatus } from '@prisma/client';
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
import { successText } from '@/common/messages/catalog';
import { EmailField, PasswordField } from '@/common/validation/fields';
import { AdminJwtAuthGuard, AdminJwtStrategy } from './admin-jwt.strategy';
import { adminUserInclude, toAdminPrincipal } from './admin-principal';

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
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: adminUserInclude,
    });
    const ok = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? this.dummyHash,
    );
    // Same answer for "no such admin" and "seller account" — never reveal which emails exist.
    if (
      !user ||
      !ok ||
      user.deletedAt ||
      user.accountType !== AccountType.PLATFORM
    )
      throw new AppError('INVALID_CREDENTIALS');
    if (user.status !== UserStatus.ACTIVE)
      throw new AppError('ACCOUNT_INACTIVE');

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return {
      status: true,
      message: successText('LOGGED_IN'),
      auth_token: this.jwt.sign({ sub: user.id.toString(), email: user.email }),
      data: toAdminPrincipal(user),
    };
  }
}

@Controller('admin-api/auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_IN')
  login(@Body() dto: AdminLoginDto) {
    return this.auth.login(dto);
  }

  @UseGuards(AdminJwtAuthGuard)
  @Get('me')
  @SuccessMessage('ADMIN_ACCOUNT_LOADED')
  me(@CurrentUser() admin: AuthenticatedAdminUser) {
    return admin;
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
