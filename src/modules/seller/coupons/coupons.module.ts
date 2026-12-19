import {
  Body,
  Controller,
  Get,
  Module,
  Post,
  Patch,
  HttpCode,
  Param,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { PageQueryDto } from '@/modules/admin/coupons/dto';
import { SellerCampaignReportResource } from '@/modules/coupons/coupon-campaign.resource';
import { CouponsModule } from '@/modules/coupons/coupons.module';
import { SellerAuthModule } from '../auth/auth.module';
import { COUPONS_MANAGE, SellerAccess, sellerActor } from '../seller-access';
import {
  CouponTargetQueryDto,
  CouponPreviewItemsDto,
  CouponVersionDto,
  EditSellerCouponDto,
  SellerCouponDto,
  SubmitCouponDto,
} from './dto';
import { OwnedCouponService } from './owned.service';
import {
  TargetOptionResource,
  OwnedCouponResource,
  SellerCouponPreviewResource,
} from './coupons.resource';

@ApiTags('Seller / Coupons')
@Controller('coupons')
@SellerAccess(COUPONS_MANAGE)
export class OwnedCouponsController {
  constructor(private readonly coupons: OwnedCouponService) {}
  @ApiOperation({
    summary: 'List my coupons with approval and operational status',
  })
  @ApiResult(OwnedCouponResource, { page: 'coupons' })
  @ApiErrors('VALIDATION_FAILED')
  @Get()
  @SuccessMessage('COUPONS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() q: PageQueryDto,
  ) {
    const { data, meta } = await this.coupons.list(user.seller.id, q);
    return ResponseBuilder.asSuccess()
      .withPagination(OwnedCouponResource.collection(data), meta, 'coupons')
      .build();
  }
  @ApiOperation({ summary: 'Create a seller-funded draft' })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'COUPON_CODE_INVALID',
    'COUPON_CODE_TAKEN',
    'COUPON_PERCENT_INVALID',
    'COUPON_REWARD_INVALID',
    'COUPON_TARGET_INVALID',
    'DATE_RANGE_INVALID',
  )
  @Post()
  @SuccessMessage('SELLER_COUPON_SAVED')
  async create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() body: SellerCouponDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.save(sellerActor(user), body),
      ),
    );
  }
  @ApiOperation({
    summary: 'Find own listings and active collections for targeting',
    description:
      '30 choices per page. Search by SKU, title, category or brand.',
  })
  @ApiResult(TargetOptionResource, { list: true })
  @ApiErrors('VALIDATION_FAILED')
  @Get('targets')
  @SuccessMessage('COUPONS_LOADED')
  async options(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() q: CouponTargetQueryDto,
  ) {
    return ResponseBuilder.success(
      TargetOptionResource.collection(
        await this.coupons.options(user.seller.id, q),
      ),
    );
  }
  @ApiOperation({ summary: 'Get my coupon and review reason' })
  @ApiResult(OwnedCouponResource)
  @ApiErrors('INVALID_ID', 'COUPON_NOT_FOUND')
  @Get(':id')
  @SuccessMessage('COUPON_LOADED')
  async detail(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.detail(user.seller.id, parseId(id)),
      ),
    );
  }
  @ApiOperation({
    summary: 'Edit an unused coupon and return it to draft',
    description:
      'Send version. To change targets send targetMode and all groups to keep.',
  })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_CODE_INVALID',
    'COUPON_CODE_TAKEN',
    'COUPON_PERCENT_INVALID',
    'COUPON_REWARD_INVALID',
    'COUPON_TARGET_INVALID',
    'DATE_RANGE_INVALID',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_ALREADY_USED',
  )
  @Patch(':id')
  @SuccessMessage('SELLER_COUPON_SAVED')
  async edit(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: EditSellerCouponDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.save(sellerActor(user), body, parseId(id)),
      ),
    );
  }
  @ApiOperation({
    summary:
      'Preview a basket of own listings at current prices, excluding shipping and taxes',
  })
  @ApiResult(SellerCouponPreviewResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_TARGET_INVALID',
  )
  @Post(':id/preview')
  @HttpCode(200)
  @SuccessMessage('COUPON_LOADED')
  async preview(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: CouponPreviewItemsDto,
  ) {
    return ResponseBuilder.success(
      SellerCouponPreviewResource.transform(
        await this.coupons.preview(user.seller.id, parseId(id), body),
      ),
    );
  }
  @ApiOperation({
    summary: 'Get my coupon performance and reversed contributions',
  })
  @ApiResult(SellerCampaignReportResource)
  @ApiErrors('INVALID_ID', 'COUPON_NOT_FOUND')
  @Get(':id/report')
  @SuccessMessage('CAMPAIGN_REPORT_LOADED')
  async report(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      SellerCampaignReportResource.transform(
        await this.coupons.report(user.seller.id, parseId(id)),
      ),
    );
  }
  @ApiOperation({
    summary: 'Accept the commitment and submit this version for review',
  })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/submit')
  @HttpCode(200)
  @SuccessMessage('SELLER_COUPON_SAVED')
  async submit(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: SubmitCouponDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.sellerAction(
          sellerActor(user),
          parseId(id),
          'submit',
          body,
        ),
      ),
    );
  }
  @ApiOperation({ summary: 'Pause my coupon' })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/pause')
  @HttpCode(200)
  @SuccessMessage('SELLER_COUPON_SAVED')
  async pause(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: CouponVersionDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.sellerAction(
          sellerActor(user),
          parseId(id),
          'pause',
          body,
        ),
      ),
    );
  }
  @ApiOperation({ summary: 'Resume my coupon' })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/resume')
  @HttpCode(200)
  @SuccessMessage('SELLER_COUPON_SAVED')
  async resume(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: CouponVersionDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.sellerAction(
          sellerActor(user),
          parseId(id),
          'resume',
          body,
        ),
      ),
    );
  }
  @ApiOperation({ summary: 'Archive my coupon' })
  @ApiResult(OwnedCouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/archive')
  @HttpCode(200)
  @SuccessMessage('SELLER_COUPON_SAVED')
  async archive(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() body: CouponVersionDto,
  ) {
    return ResponseBuilder.success(
      OwnedCouponResource.transform(
        await this.coupons.sellerAction(
          sellerActor(user),
          parseId(id),
          'archive',
          body,
        ),
      ),
    );
  }
}
@Module({
  imports: [SellerAuthModule, CouponsModule],
  controllers: [OwnedCouponsController],
})
export class SellerCouponsModule {}
