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
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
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
  CustomerProfileResource,
  DeletedAccountResource,
} from './profile.resource';
import { UserProfileService } from './profile.service';

const customerId = (c: AuthenticatedCustomer) => c.id;

/**
 * The customer's own profile (Edit profile screen). Every route needs the bearer token.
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

  @ApiOperation({ summary: 'Get the customer profile' })
  @ApiResult(CustomerProfileResource)
  @Get('profile/me')
  @SuccessMessage('PROFILE_LOADED')
  getMe(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.loadProfile(customer);
  }

  /** Name, email, gender, date of birth, alternate number. The mobile number changes only through the OTP API. */
  @ApiOperation({ summary: 'Edit profile fields' })
  @ApiForm()
  @ApiResult(CustomerProfileResource)
  @Patch('profile/me')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateMe(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  /** multipart/form-data, field "file": JPG, PNG or WEBP up to 5 MB. Replaces the current photo. */
  @ApiOperation({ summary: 'Replace the profile photo' })
  @ApiFileUpload()
  @ApiResult(CustomerProfileResource)
  @Post('profile/me/photo')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PHOTO_UPDATED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_PROFILE_PHOTO_BYTES, files: 1 },
    }),
  )
  async uploadPhoto(
    @CurrentUser() customer: AuthenticatedCustomer,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    const row = await this.profile.updatePhoto(customerId(customer), file);
    return ResponseBuilder.success(CustomerProfileResource.transform(row));
  }

  /** The photo itself — `photoUrl` in the profile points here. `private` keeps it out of shared caches. */
  @ApiOperation({ summary: 'Download the profile photo' })
  @ApiFileResponse()
  @Get('profile/me/photo')
  @Header('Cache-Control', 'private, max-age=86400')
  photo(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.profile.getPhoto(customerId(customer));
  }

  // ------------------------------------------- older routes, kept for app builds

  @ApiOperation({ summary: 'Get profile via the legacy route' })
  @ApiResult(CustomerProfileResource)
  @Get('profile')
  @SuccessMessage('PROFILE_LOADED')
  getProfile(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.loadProfile(customer);
  }

  @ApiOperation({ summary: 'Update profile via POST' })
  @ApiForm()
  @ApiResult(CustomerProfileResource)
  @Post('profile')
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PROFILE_UPDATED')
  updateProfile(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  @ApiOperation({ summary: 'Update profile via PATCH' })
  @ApiForm()
  @ApiResult(CustomerProfileResource)
  @Patch('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePatch(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  @ApiOperation({ summary: 'Update profile via PUT' })
  @ApiForm()
  @ApiResult(CustomerProfileResource)
  @Put('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePut(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  @ApiOperation({ summary: 'Close the account via the profile route' })
  @ApiForm()
  @ApiResult(DeletedAccountResource)
  @Delete('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CUSTOMER_ACCOUNT_DELETED')
  deleteProfile(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(customer, dto);
  }

  @ApiOperation({ summary: 'Close the customer account' })
  @ApiForm()
  @ApiResult(DeletedAccountResource)
  @Delete('account')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CUSTOMER_ACCOUNT_DELETED')
  deleteAccount(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(customer, dto);
  }

  // -------------------------------------------------------------------------

  private async loadProfile(customer: AuthenticatedCustomer) {
    const row = await this.profile.getProfile(customerId(customer));
    return ResponseBuilder.success(CustomerProfileResource.transform(row));
  }

  private async saveProfile(
    customer: AuthenticatedCustomer,
    dto: UpdateProfileDto,
  ) {
    const row = await this.profile.updateProfile(customerId(customer), dto);
    return ResponseBuilder.success(CustomerProfileResource.transform(row));
  }

  private async closeAccount(
    customer: AuthenticatedCustomer,
    dto: DeleteAccountDto,
  ) {
    const result = await this.profile.deleteAccount(customerId(customer), dto);
    return ResponseBuilder.success(DeletedAccountResource.transform(result));
  }
}
