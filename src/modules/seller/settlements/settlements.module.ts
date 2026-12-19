import { Controller, Get, Header, Module } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { demoAccount } from '@/modules/settlements/account';
import { localDemoEnabled } from '@/modules/settlements/local-demo';
import { DemoAccountResource } from '@/modules/settlements/settlements.resource';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerAccess } from '../seller-access';

@ApiTags('Seller / Settlements')
@Controller('settlement-demo')
@SellerAccess('finance.read')
export class SellerSettlementsController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'View this seller’s demo earnings, holds and payout history',
  })
  @ApiResult(DemoAccountResource)
  @SuccessMessage('PAYOUTS_LOADED')
  async statement(@CurrentUser() user: AuthenticatedSellerUser) {
    if (!localDemoEnabled() || user.seller.onboardingStatusKey !== 'APPROVED')
      throw new AppError('FORBIDDEN');
    return ResponseBuilder.success(
      await demoAccount(this.prisma, user.seller.id),
    );
  }
}

@Module({
  imports: [SellerAuthModule],
  controllers: [SellerSettlementsController],
})
export class SellerSettlementsModule {}
