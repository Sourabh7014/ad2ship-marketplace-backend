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
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { SellerAuthService } from './auth.service';
import { SellerRegisterDto } from './dto/register.dto';
import { SellerLoginDto } from './dto/login.dto';
import {
  ChangePasswordDto,
  CheckOldPasswordDto,
} from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SellerJwtAuthGuard } from './jwt-auth.guard';

@Controller('seller-api/auth')
export class SellerAuthController {
  constructor(private readonly authService: SellerAuthService) {}

  @Post('register')
  @SuccessMessage('SELLER_REGISTERED')
  register(@Body() dto: SellerRegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('LOGGED_IN')
  login(@Body() dto: SellerLoginDto) {
    return this.authService.login(dto);
  }

  @UseGuards(SellerJwtAuthGuard)
  @Get('me')
  @SuccessMessage('ACCOUNT_LOADED')
  getMe(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.authService.getMe(user.id);
  }

  @UseGuards(SellerJwtAuthGuard)
  @Patch('me')
  @SuccessMessage('ACCOUNT_UPDATED')
  updateMe(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateMe(user.id, dto);
  }

  @UseGuards(SellerJwtAuthGuard)
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PASSWORD_CHANGED')
  changePassword(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.id, dto);
  }

  /** Answers 200 either way; data.valid tells whether the password matched. */
  @UseGuards(SellerJwtAuthGuard)
  @Post('check-old-password')
  @HttpCode(HttpStatus.OK)
  checkOldPassword(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CheckOldPasswordDto,
  ) {
    return this.authService.checkOldPassword(user.id, dto);
  }
}
