import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { SellerAuthService, SellerSession } from './auth.service';
import {
  PasswordCheckResource,
  SellerAuthResource,
  SellerMeResource,
} from './auth.resource';
import { SellerRegisterDto } from './dto/register.dto';
import { SellerLoginDto } from './dto/login.dto';
import {
  ChangePasswordDto,
  CheckOldPasswordDto,
} from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SellerJwtAuthGuard } from './jwt-auth.guard';

/** Login / register answer: the member in `data`, the JWT in `auth_token`. */
const sessionResponse = ({ token, member }: SellerSession) =>
  ResponseBuilder.asSuccess()
    .withData(SellerAuthResource.transform(member))
    .with('auth_token', token)
    .build();

@ApiTags('Seller / Auth')
@Controller('auth')
export class SellerAuthController {
  constructor(private readonly authService: SellerAuthService) {}

  @ApiOperation({ summary: 'Register a seller and sign in' })
  @ApiResult(SellerAuthResource, { token: true })
  @Post('register')
  @SuccessMessage('SELLER_REGISTERED')
  async register(@Body() dto: SellerRegisterDto) {
    return sessionResponse(await this.authService.register(dto));
  }

  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiResult(SellerAuthResource, { token: true })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_IN')
  async login(@Body() dto: SellerLoginDto) {
    return sessionResponse(await this.authService.login(dto));
  }

  @ApiOperation({ summary: 'Get the signed-in seller' })
  @ApiResult(SellerMeResource)
  @ApiBearerAuth('seller')
  @UseGuards(SellerJwtAuthGuard)
  @Get('me')
  @SuccessMessage('ACCOUNT_LOADED')
  async getMe(@CurrentUser() user: AuthenticatedSellerUser) {
    const me = await this.authService.getMe(user.id);
    return ResponseBuilder.success(SellerMeResource.transform(me));
  }

  @ApiOperation({ summary: 'Edit the signed-in seller' })
  @ApiResult(SellerMeResource)
  @ApiBearerAuth('seller')
  @UseGuards(SellerJwtAuthGuard)
  @Patch('me')
  @SuccessMessage('ACCOUNT_UPDATED')
  async updateMe(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: UpdateProfileDto,
  ) {
    const me = await this.authService.updateMe(user.id, dto);
    return ResponseBuilder.success(SellerMeResource.transform(me));
  }

  @ApiOperation({ summary: 'Change the password' })
  @ApiResult(null)
  @ApiBearerAuth('seller')
  @UseGuards(SellerJwtAuthGuard)
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PASSWORD_CHANGED')
  async changePassword(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.authService.changePassword(user.id, dto);
    return ResponseBuilder.success(null);
  }

  /** Answers 200 either way; data.valid tells whether the password matched. */
  @ApiOperation({ summary: 'Check the current password' })
  @ApiResult(PasswordCheckResource)
  @ApiBearerAuth('seller')
  @UseGuards(SellerJwtAuthGuard)
  @Post('check-old-password')
  @HttpCode(HttpStatus.OK)
  async checkOldPassword(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CheckOldPasswordDto,
  ) {
    const { message, data } = await this.authService.checkOldPassword(
      user.id,
      dto,
    );
    return ResponseBuilder.success(
      PasswordCheckResource.transform(data),
      message,
    );
  }
}
