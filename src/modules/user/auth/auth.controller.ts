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
import { UserAuthService } from './auth.service';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { UserJwtAuthGuard } from './guards/user-jwt-auth.guard';

/**
 * Customer app login by mobile OTP (sign-up and login are the same flow).
 * Bodies may be JSON or multipart/form-data (text fields only).
 */
@Controller('user-api/auth')
export class UserAuthController {
  constructor(private readonly auth: UserAuthService) {}

  @Post('send-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  sendOtp(@Body() dto: SendOtpDto) {
    return this.auth.sendOtp(dto);
  }

  @Post('resend-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  resendOtp(@Body() dto: ResendOtpDto) {
    return this.auth.resendOtp(dto);
  }

  @Post('verify-otp')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: Request) {
    return this.auth.verifyOtp(dto, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @UseGuards(UserJwtAuthGuard)
  @Get('me')
  @SuccessMessage('PROFILE_LOADED')
  me(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.auth.me(customer);
  }

  @UseGuards(UserJwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.auth.logout(customer);
  }
}
