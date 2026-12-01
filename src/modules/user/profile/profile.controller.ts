import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UserProfileService } from './profile.service';

const customerId = (c: AuthenticatedCustomer) => BigInt(c.id);

/** Customer profile. POST / PATCH / PUT all update (kept for existing app builds). */
@UseGuards(UserJwtAuthGuard)
@Controller('user-api')
export class UserProfileController {
  constructor(private readonly profile: UserProfileService) {}

  @Get('profile')
  @SuccessMessage('PROFILE_LOADED')
  getProfile(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.profile.getProfile(customerId(customer));
  }

  @Post('profile')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  updateProfile(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.profile.updateProfile(customerId(customer), dto);
  }

  @Patch('profile')
  @UseInterceptors(NoFilesInterceptor())
  updateProfilePatch(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.profile.updateProfile(customerId(customer), dto);
  }

  @Put('profile')
  @UseInterceptors(NoFilesInterceptor())
  updateProfilePut(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.profile.updateProfile(customerId(customer), dto);
  }

  @Delete('profile')
  @UseInterceptors(NoFilesInterceptor())
  deleteProfile(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.profile.deleteAccount(customerId(customer), dto);
  }

  @Delete('account')
  @UseInterceptors(NoFilesInterceptor())
  deleteAccount(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.profile.deleteAccount(customerId(customer), dto);
  }
}
