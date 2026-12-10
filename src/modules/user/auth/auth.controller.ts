import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CustomerResource } from '../customer.resource';
import { CustomerProfileResource } from '../profile/profile.resource';
import {
  EmailOtpSentResource,
  MobileChangeTokenResource,
  OtpLoginResource,
  OtpSentResource,
} from './auth.resource';
import { UserAuthService } from './auth.service';
import { UserContactService } from './contact.service';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { UserJwtAuthGuard } from './guards/user-jwt-auth.guard';
import { UserSessionService } from './user-session.service';

/**
 * The customer app's one OTP API (send-otp / verify-otp), plus who-am-I and logout.
 * `method` says what the OTP is for — LOGIN (default), EMAIL, MOBILE, NEW_MOBILE; see
 * OTP_METHODS in ./dto/send-otp.dto.ts. Every method but LOGIN needs the bearer token.
 * Bodies may be JSON or multipart/form-data (text fields only).
 */
@Controller('auth')
export class UserAuthController {
  constructor(
    private readonly auth: UserAuthService,
    private readonly contact: UserContactService,
    private readonly sessions: UserSessionService,
  ) {}

  /** resend-otp is the same call, kept for app builds that use it. */
  @Post(['send-otp', 'resend-otp'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async sendOtp(@Body() dto: SendOtpDto, @Req() req: Request) {
    if (dto.method === 'LOGIN') {
      const { message, data } = await this.auth.sendOtp(dto);
      return ResponseBuilder.success(OtpSentResource.transform(data), message);
    }

    const customer = await this.sessions.authenticate(req);
    if (dto.method === 'EMAIL') {
      const { message, data } = await this.contact.sendEmailOtp(customer.id);
      return ResponseBuilder.success(
        EmailOtpSentResource.transform(data),
        message,
      );
    }
    const { message, data } =
      dto.method === 'MOBILE'
        ? await this.contact.sendCurrentMobileOtp(customer.id)
        : await this.contact.sendNewMobileOtp(
            customer.id,
            dto.phone,
            dto.changeToken,
          );
    return ResponseBuilder.success(OtpSentResource.transform(data), message);
  }

  /**
   * LOGIN answers with the session token (in `data.token` and, like the seller panel's login,
   * in `auth_token`); MOBILE with the changeToken; EMAIL and NEW_MOBILE with the updated profile.
   */
  @Post('verify-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: Request) {
    if (dto.method === 'LOGIN') {
      const { message, data } = await this.auth.verifyOtp(dto, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      return ResponseBuilder.asSuccess()
        .withMessage(message)
        .withData(OtpLoginResource.transform(data))
        .with('auth_token', data.token)
        .build();
    }

    const customer = await this.sessions.authenticate(req);
    if (dto.method === 'MOBILE') {
      const { message, data } = await this.contact.verifyCurrentMobile(
        customer.id,
        dto.otp,
      );
      return ResponseBuilder.success(
        MobileChangeTokenResource.transform(data),
        message,
      );
    }
    const { message, data } =
      dto.method === 'EMAIL'
        ? await this.contact.verifyEmail(customer.id, dto.otp)
        : await this.contact.changeMobile(
            customer.id,
            dto.phone,
            dto.otp,
            dto.changeToken,
          );
    return ResponseBuilder.success(
      CustomerProfileResource.transform(data),
      message,
    );
  }

  @UseGuards(UserJwtAuthGuard)
  @Get('me')
  @SuccessMessage('PROFILE_LOADED')
  async me(@CurrentUser() customer: AuthenticatedCustomer) {
    const row = await this.auth.me(customer);
    return ResponseBuilder.success(CustomerResource.transform(row));
  }

  @UseGuards(UserJwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_OUT')
  async logout(@CurrentUser() customer: AuthenticatedCustomer) {
    await this.auth.logout(customer);
    return ResponseBuilder.success(null);
  }
}
