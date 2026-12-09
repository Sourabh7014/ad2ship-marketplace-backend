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
import { AuthenticatedUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  UserProfileResource,
  DeletedAccountResource,
} from './profile.resource';
import { UserProfileService } from './profile.service';

const userId = (c: AuthenticatedUser) => c.id;

@UseGuards(UserJwtAuthGuard)
@Controller()
export class UserProfileController {
  constructor(private readonly profile: UserProfileService) {}

  @Get('profile')
  @SuccessMessage('PROFILE_LOADED')
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    const row = await this.profile.getProfile(userId(user));
    return ResponseBuilder.success(UserProfileResource.transform(row));
  }

  @Post('profile')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PROFILE_UPDATED')
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  @Patch('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePatch(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  @Put('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePut(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  @Delete('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('USER_ACCOUNT_DELETED')
  deleteProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(user, dto);
  }

  @Delete('account')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('USER_ACCOUNT_DELETED')
  deleteAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(user, dto);
  }

  // -------------------------------------------------------------------------

  private async saveProfile(user: AuthenticatedUser, dto: UpdateProfileDto) {
    const row = await this.profile.updateProfile(userId(user), dto);
    return ResponseBuilder.success(UserProfileResource.transform(row));
  }

  private async closeAccount(user: AuthenticatedUser, dto: DeleteAccountDto) {
    const result = await this.profile.deleteAccount(userId(user), dto);
    return ResponseBuilder.success(DeletedAccountResource.transform(result));
  }
}
