import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { SellerJwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';
import { SellerStoreService } from './store.service';

/** Store-level preferences (notification switches). Any team member can read; changing needs permission. */
@Controller('seller-api/store')
@UseGuards(SellerJwtAuthGuard, PermissionsGuard)
export class SellerStoreController {
  constructor(private readonly store: SellerStoreService) {}

  @Get('settings')
  @SuccessMessage('STORE_SETTINGS_LOADED')
  getSettings(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.store.getSettings(BigInt(user.seller.id));
  }

  @Patch('settings')
  @RequirePermissions('store.settings.manage')
  @SuccessMessage('STORE_SETTINGS_SAVED')
  updateSettings(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: UpdateStoreSettingsDto,
  ) {
    return this.store.updateSettings(BigInt(user.seller.id), dto);
  }
}
