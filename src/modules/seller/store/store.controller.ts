import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { SellerJwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';
import { StoreSettingsResource } from './store.resource';
import { SellerStoreService } from './store.service';

/** Store-level preferences (notification switches). Any team member can read; changing needs permission. */
@Controller('store')
@UseGuards(SellerJwtAuthGuard, PermissionsGuard)
export class SellerStoreController {
  constructor(private readonly store: SellerStoreService) {}

  @Get('settings')
  @SuccessMessage('STORE_SETTINGS_LOADED')
  async getSettings(@CurrentUser() user: AuthenticatedSellerUser) {
    const row = await this.store.getSettings(BigInt(user.seller.id));
    return ResponseBuilder.success({
      settings: StoreSettingsResource.transform(row),
    });
  }

  @Patch('settings')
  @RequirePermissions('store.settings.manage')
  @SuccessMessage('STORE_SETTINGS_SAVED')
  async updateSettings(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: UpdateStoreSettingsDto,
  ) {
    const row = await this.store.updateSettings(BigInt(user.seller.id), dto);
    return ResponseBuilder.success({
      settings: StoreSettingsResource.transform(row),
    });
  }
}
