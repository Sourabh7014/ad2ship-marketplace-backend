import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, NoFilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { UploadedFileLike } from '@/common/storage/file-type';
import { MAX_PROFILE_PHOTO_BYTES } from '@/common/storage/profile-photo-storage.service';
import {
  ApiFileResponse,
  ApiFileUpload,
  ApiForm,
  ApiResult,
} from '@/common/swagger/api-result';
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

/**
 * The user's own profile (Edit profile screen). Every route needs the bearer token.
 * Text bodies may be JSON or multipart/form-data; the photo upload is multipart.
 * Verifying the email and changing the mobile number go through the one OTP API:
 * POST auth/send-otp and auth/verify-otp with method EMAIL, MOBILE or NEW_MOBILE.
 */
@ApiTags('User / Profile')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller()
export class UserProfileController {
  constructor(private readonly profile: UserProfileService) {}

  // ------------------------------------------------------------- profile/me

  @ApiOperation({ summary: 'Get the user profile' })
  @ApiResult(UserProfileResource)
  @Get('profile/me')
  @SuccessMessage('PROFILE_LOADED')
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.loadProfile(user);
  }

  /** Name, email, gender, date of birth, alternate number. The mobile number changes only through the OTP API. */
  @ApiOperation({ summary: 'Edit profile fields' })
  @ApiForm()
  @ApiResult(UserProfileResource)
  @Patch('profile/me')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  /** multipart/form-data, field "file": JPG, PNG or WEBP up to 5 MB. Replaces the current photo. */
  @ApiOperation({ summary: 'Replace the profile photo' })
  @ApiFileUpload()
  @ApiResult(UserProfileResource)
  @Post('profile/me/photo')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PHOTO_UPDATED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_PROFILE_PHOTO_BYTES, files: 1 },
    }),
  )
  async uploadPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    const row = await this.profile.updatePhoto(userId(user), file);
    return ResponseBuilder.success(UserProfileResource.transform(row));
  }

  /** The photo itself — `photoUrl` in the profile points here. `private` keeps it out of shared caches. */
  @ApiOperation({ summary: 'Download the profile photo' })
  @ApiFileResponse()
  @Get('profile/me/photo')
  @Header('Cache-Control', 'private, max-age=86400')
  photo(@CurrentUser() user: AuthenticatedUser) {
    return this.profile.getPhoto(userId(user));
  }

  // ------------------------------------------- older routes, kept for app builds

  @ApiOperation({ summary: 'Get profile via the legacy route' })
  @ApiResult(UserProfileResource)
  @Get('profile')
  @SuccessMessage('PROFILE_LOADED')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.loadProfile(user);
  }

  @ApiOperation({ summary: 'Update profile via POST' })
  @ApiForm()
  @ApiResult(UserProfileResource)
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

  @ApiOperation({ summary: 'Update profile via PATCH' })
  @ApiForm()
  @ApiResult(UserProfileResource)
  @Patch('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePatch(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  @ApiOperation({ summary: 'Update profile via PUT' })
  @ApiForm()
  @ApiResult(UserProfileResource)
  @Put('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePut(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(user, dto);
  }

  @ApiOperation({ summary: 'Close the account via the profile route' })
  @ApiForm()
  @ApiResult(DeletedAccountResource)
  @Delete('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('USER_ACCOUNT_DELETED')
  deleteProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(user, dto);
  }

  @ApiOperation({ summary: 'Close the user account' })
  @ApiForm()
  @ApiResult(DeletedAccountResource)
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

  private async loadProfile(user: AuthenticatedUser) {
    const row = await this.profile.getProfile(userId(user));
    return ResponseBuilder.success(UserProfileResource.transform(row));
  }

  private async saveProfile(user: AuthenticatedUser, dto: UpdateProfileDto) {
    const row = await this.profile.updateProfile(userId(user), dto);
    return ResponseBuilder.success(UserProfileResource.transform(row));
  }

  private async closeAccount(user: AuthenticatedUser, dto: DeleteAccountDto) {
    const result = await this.profile.deleteAccount(userId(user), dto);
    return ResponseBuilder.success(DeletedAccountResource.transform(result));
  }
}
