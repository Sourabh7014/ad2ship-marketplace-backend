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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiForm, ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserResource } from '../user.resource';
import { UserProfileResource } from '../profile/profile.resource';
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
 * The user app's one OTP API (send-otp / verify-otp), plus who-am-I and logout.
 * `method` says what the OTP is for — LOGIN (default), EMAIL, MOBILE, NEW_MOBILE; see
 * OTP_METHODS in ./dto/send-otp.dto.ts. Every method but LOGIN needs the bearer token.
 * Bodies may be JSON or multipart/form-data (text fields only).
 */
@ApiTags('User / Auth')
@Controller('auth')
export class UserAuthController {
  constructor(
    private readonly auth: UserAuthService,
    private readonly contact: UserContactService,
    private readonly sessions: UserSessionService,
  ) {}

  /** resend-otp is the same call, kept for app builds that use it. */
  @ApiOperation({
    summary: 'Request a login or contact verification code',
    security: [{ user: [] }, {}],
    description:
      'LOGIN is public and is the default. EMAIL and MOBILE require a user token. For NEW_MOBILE send the user token, new phone and changeToken returned by MOBILE verification.',
  })
  @ApiForm()
  @ApiResult([OtpSentResource, EmailOtpSentResource])
  @Post(['send-otp', 'resend-otp'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  async sendOtp(@Body() dto: SendOtpDto, @Req() req: Request) {
    if (dto.method === 'LOGIN') {
      const { message, data } = await this.auth.sendOtp(dto);
      return ResponseBuilder.success(OtpSentResource.transform(data), message);
    }

    const user = await this.sessions.authenticate(req);
    if (dto.method === 'EMAIL') {
      const { message, data } = await this.contact.sendEmailOtp(user.id);
      return ResponseBuilder.success(
        EmailOtpSentResource.transform(data),
        message,
      );
    }
    const { message, data } =
      dto.method === 'MOBILE'
        ? await this.contact.sendCurrentMobileOtp(user.id)
        : await this.contact.sendNewMobileOtp(
            user.id,
            dto.phone,
            dto.changeToken,
          );
    return ResponseBuilder.success(OtpSentResource.transform(data), message);
  }

  /**
   * LOGIN answers with the session token (in `data.token` and, like the seller panel's login,
   * in `auth_token`); MOBILE with the changeToken; EMAIL and NEW_MOBILE with the updated profile.
   */
  @ApiOperation({
    summary: 'Verify a code and complete the requested action',
    security: [{ user: [] }, {}],
    description:
      'LOGIN is public and is the default. EMAIL and MOBILE require a user token. For NEW_MOBILE send the user token, new phone and changeToken returned by MOBILE verification.',
  })
  @ApiForm()
  @ApiResult(
    [OtpLoginResource, MobileChangeTokenResource, UserProfileResource],
    { token: 'loginOnly' },
  )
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

    const user = await this.sessions.authenticate(req);
    if (dto.method === 'MOBILE') {
      const { message, data } = await this.contact.verifyCurrentMobile(
        user.id,
        dto.otp,
      );
      return ResponseBuilder.success(
        MobileChangeTokenResource.transform(data),
        message,
      );
    }
    const { message, data } =
      dto.method === 'EMAIL'
        ? await this.contact.verifyEmail(user.id, dto.otp)
        : await this.contact.changeMobile(
            user.id,
            dto.phone,
            dto.otp,
            dto.changeToken,
          );
    return ResponseBuilder.success(
      UserProfileResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Get the signed-in user' })
  @ApiResult(UserResource)
  @ApiBearerAuth('user')
  @UseGuards(UserJwtAuthGuard)
  @Get('me')
  @SuccessMessage('PROFILE_LOADED')
  async me(@CurrentUser() user: AuthenticatedUser) {
    const row = await this.auth.me(user);
    return ResponseBuilder.success(UserResource.transform(row));
  }

  @ApiOperation({ summary: 'End this user session' })
  @ApiResult(null)
  @ApiBearerAuth('user')
  @UseGuards(UserJwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_OUT')
  async logout(@CurrentUser() user: AuthenticatedUser) {
    await this.auth.logout(user);
    return ResponseBuilder.success(null);
  }
}
