import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SellerJwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';
import { SellerStoreService } from './store.service';

@Controller('seller-api/store')
@UseGuards(SellerJwtAuthGuard)
export class SellerStoreController {
  constructor(private readonly storeService: SellerStoreService) {}

  @Get('settings')
  async getSettings(@CurrentUser() user: any) {
    if (!user.seller?.id) {
      throw new ForbiddenException('No seller account associated with user');
    }
    return this.storeService.getSettings(user.seller.id);
  }

  @Patch('settings')
  async updateSettings(
    @CurrentUser() user: any,
    @Body() dto: UpdateStoreSettingsDto,
  ) {
    if (!user.seller?.id) {
      throw new ForbiddenException('No seller account associated with user');
    }
    return this.storeService.updateSettings(user.seller.id, dto);
  }
}

