import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { SellerJwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';
import { StoreSettingsResource } from './store.resource';
import { SellerStoreService } from './store.service';

/** Store-level preferences (notification switches). Any team member can read; changing needs permission. */
@ApiTags('Seller / Store')
@Controller('store')
@ApiBearerAuth('seller')
@UseGuards(SellerJwtAuthGuard, PermissionsGuard)
export class SellerStoreController {
  constructor(private readonly store: SellerStoreService) {}

  @ApiOperation({ summary: 'Get store settings' })
  @ApiResult(StoreSettingsResource, { key: 'settings' })
  @Get('settings')
  @SuccessMessage('STORE_SETTINGS_LOADED')
  async getSettings(@CurrentUser() user: AuthenticatedSellerUser) {
    const row = await this.store.getSettings(user.seller.id);
    return ResponseBuilder.success({
      settings: StoreSettingsResource.transform(row),
    });
  }

  @ApiOperation({ summary: 'Update notification settings' })
  @ApiResult(StoreSettingsResource, { key: 'settings' })
  @Patch('settings')
  @RequirePermissions('store.settings.manage')
  @SuccessMessage('STORE_SETTINGS_SAVED')
  async updateSettings(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: UpdateStoreSettingsDto,
  ) {
    const row = await this.store.updateSettings(user.seller.id, dto);
    return ResponseBuilder.success({
      settings: StoreSettingsResource.transform(row),
    });
  }
}
