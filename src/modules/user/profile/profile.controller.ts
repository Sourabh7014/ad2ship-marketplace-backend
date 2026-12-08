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
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  CustomerProfileResource,
  DeletedAccountResource,
} from './profile.resource';
import { UserProfileService } from './profile.service';

const customerId = (c: AuthenticatedCustomer) => BigInt(c.id);

@UseGuards(UserJwtAuthGuard)
@Controller()
export class UserProfileController {
  constructor(private readonly profile: UserProfileService) {}

  @Get('profile')
  @SuccessMessage('PROFILE_LOADED')
  async getProfile(@CurrentUser() customer: AuthenticatedCustomer) {
    const row = await this.profile.getProfile(customerId(customer));
    return ResponseBuilder.success(CustomerProfileResource.transform(row));
  }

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

  @Patch('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePatch(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  @Put('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('PROFILE_UPDATED')
  updateProfilePut(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.saveProfile(customer, dto);
  }

  @Delete('profile')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CUSTOMER_ACCOUNT_DELETED')
  deleteProfile(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.closeAccount(customer, dto);
  }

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
