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
import { OtpLoginResource, OtpSentResource } from './auth.resource';
import { UserAuthService } from './auth.service';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { UserJwtAuthGuard } from './guards/user-jwt-auth.guard';

/**
 * Customer app login by mobile OTP (sign-up and login are the same flow).
 * Bodies may be JSON or multipart/form-data (text fields only).
 */
@Controller('auth')
export class UserAuthController {
  constructor(private readonly auth: UserAuthService) {}

  @Post('send-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async sendOtp(@Body() dto: SendOtpDto) {
    const { message, data } = await this.auth.sendOtp(dto);
    return ResponseBuilder.success(OtpSentResource.transform(data), message);
  }

  @Post('resend-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async resendOtp(@Body() dto: ResendOtpDto) {
    const { message, data } = await this.auth.resendOtp(dto);
    return ResponseBuilder.success(OtpSentResource.transform(data), message);
  }

  /** The token is in `data.token` and, like the seller panel's login, in `auth_token`. */
  @Post('verify-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: Request) {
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
