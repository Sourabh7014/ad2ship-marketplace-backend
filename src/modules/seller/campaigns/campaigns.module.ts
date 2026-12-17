import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CouponAgreementStatus, Prisma } from '@prisma/client';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { paginate } from '@/common/utils/paginate';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { couponInclude, sellerKey } from '@/modules/checkout/coupon-rules';
import { CouponAgreementsService } from '@/modules/coupons/coupon-agreements.service';
import {
  CampaignEstimateResource,
  SellerCampaignReportResource,
  SellerCampaignResource,
} from '@/modules/coupons/coupon-campaign.resource';
import {
  CouponEconomicsService,
  NOT_INCLUDED,
} from '@/modules/coupons/coupon-economics.service';
import { CouponReportsService } from '@/modules/coupons/coupon-reports.service';
import { CouponsModule } from '@/modules/coupons/coupons.module';
import { istToday } from '../products/catalog-rules';
import { SellerAuthModule } from '../auth/auth.module';
import {
  CAMPAIGNS_MANAGE,
  SellerAccess,
  SellerActor,
  sellerActor,
} from '../seller-access';
import {
  AcceptCampaignDto,
  CampaignListQueryDto,
  CampaignPageQueryDto,
  CampaignReportQueryDto,
  LeaveCampaignDto,
} from './campaigns.dto';

const campaignInclude = {
  coupon: {
    select: {
      id: true,
      code: true,
      title: true,
      description: true,
      fundedBy: true,
      isActive: true,
    },
  },
} satisfies Prisma.CouponAgreementInclude;
type CampaignRow = Prisma.CouponAgreementGetPayload<{
  include: typeof campaignInclude;
}>;

/** Coupon campaigns a seller is asked to pay for. Only ever this seller's own agreements. */
@Injectable()
export class SellerCampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agreements: CouponAgreementsService,
    private readonly economics: CouponEconomicsService,
    private readonly reports: CouponReportsService,
  ) {}

  async list(sellerId: string, query: CampaignListQueryDto) {
    const { data, meta } = await paginate<CampaignRow>(
      this.prisma.couponAgreement,
      {
        where: {
          sellerId,
          status: query.status,
          coupon: { ownerSellerId: null },
        },
        include: campaignInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { meta, data: await this.withSpending(sellerId, data) };
  }

  async detail(sellerId: string, id: string) {
    const row = await this.prisma.couponAgreement.findFirst({
      where: { id, sellerId, coupon: { ownerSellerId: null } },
      include: campaignInclude,
    });
    if (!row) throw new AppError('SELLER_CAMPAIGN_NOT_FOUND');
    return (await this.withSpending(sellerId, [row]))[0];
  }

  /** What one unit of each of the seller's covered items would mean. */
  async estimate(sellerId: string, id: string, query: CampaignPageQueryDto) {
    const { couponId } = await this.detail(sellerId, id);
    const coupon = await this.prisma.coupon.findUniqueOrThrow({
      where: { id: couponId },
      include: couponInclude(istToday(), [sellerId]),
    });
    const { data, meta } = await this.economics.perUnit(coupon, {
      ...query,
      sellerId,
    });
    return {
      meta,
      data: {
        isEstimate: true,
        notIncluded: [...NOT_INCLUDED],
        minOrderValue: coupon.minOrderValue,
        items: data,
      },
    };
  }

  async accept(actor: SellerActor, id: string, dto: AcceptCampaignDto) {
    const current = await this.agreements.accept(
      actor.sellerId,
      actor.userId,
      id,
      dto,
    );
    return this.detail(actor.sellerId, current);
  }

  async leave(
    actor: SellerActor,
    id: string,
    dto: LeaveCampaignDto,
    from: CouponAgreementStatus,
  ) {
    await this.agreements.leave(
      actor.sellerId,
      actor.userId,
      id,
      dto.reason || null,
      from,
    );
    return this.detail(actor.sellerId, id);
  }

  report(sellerId: string, query: CampaignReportQueryDto) {
    return this.reports.seller(sellerId, query, query.page, query.limit);
  }

  private async withSpending(sellerId: string, rows: CampaignRow[]) {
    const budgets = await this.prisma.couponBudget.findMany({
      where: {
        couponId: { in: rows.map((r) => r.couponId) },
        key: sellerKey(sellerId),
      },
    });
    return rows.map((r) => ({
      ...r,
      budget: budgets.find((b) => b.couponId === r.couponId) ?? null,
    }));
  }
}

/**
 * Coupon campaigns. Every route needs campaigns.manage and only shows the seller's own part: not
 * which other sellers take part, what they pay, or what the campaign costs altogether.
 */
@ApiTags('Seller / Campaigns')
@Controller('campaigns')
@SellerAccess(CAMPAIGNS_MANAGE)
export class SellerCampaignsController {
  constructor(private readonly campaigns: SellerCampaignsService) {}

  /** ?status &page &limit — `data.campaigns`, newest first. INVITED ones wait for an answer. */
  @ApiOperation({ summary: 'List coupon campaigns' })
  @ApiResult(SellerCampaignResource, { page: 'campaigns' })
  @ApiErrors('VALIDATION_FAILED')
  @Get()
  @SuccessMessage('SELLER_CAMPAIGNS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: CampaignListQueryDto,
  ) {
    const { data, meta } = await this.campaigns.list(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        SellerCampaignResource.collection(data),
        meta,
        'campaigns',
      )
      .build();
  }

  /** ?from &to &page &limit — `data.campaigns`: what each campaign cost and sold for this seller. */
  @ApiOperation({ summary: 'Get the campaign report' })
  @ApiResult(SellerCampaignReportResource, { page: 'campaigns' })
  @ApiErrors('VALIDATION_FAILED')
  @Get('report')
  @SuccessMessage('CAMPAIGN_REPORT_LOADED')
  async report(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: CampaignReportQueryDto,
  ) {
    const { data, meta } = await this.campaigns.report(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        SellerCampaignReportResource.collection(data),
        meta,
        'campaigns',
      )
      .build();
  }

  @ApiOperation({ summary: 'Get a coupon campaign' })
  @ApiResult(SellerCampaignResource)
  @ApiErrors('INVALID_ID', 'SELLER_CAMPAIGN_NOT_FOUND')
  @Get(':id')
  @SuccessMessage('SELLER_CAMPAIGN_LOADED')
  async detail(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const row = await this.campaigns.detail(user.seller.id, parseId(id));
    return ResponseBuilder.success(SellerCampaignResource.transform(row));
  }

  /** ?page &limit of the seller's covered items. Show it before the seller agrees. */
  @ApiOperation({ summary: 'Estimate a campaign per item' })
  @ApiResult(CampaignEstimateResource, { paged: true })
  @ApiErrors('VALIDATION_FAILED', 'SELLER_CAMPAIGN_NOT_FOUND')
  @Get(':id/estimate')
  @SuccessMessage('CAMPAIGN_ESTIMATE_LOADED')
  async estimate(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Query() query: CampaignPageQueryDto,
  ) {
    const { data, meta } = await this.campaigns.estimate(
      user.seller.id,
      parseId(id),
      query,
    );
    return ResponseBuilder.pagedObject(
      CampaignEstimateResource.transform(data),
      meta,
    );
  }

  /**
   * { maxCommitment, termsHash } — agree to pay the share, up to that amount. Nothing is paid
   * without it. When the terms changed since they were loaded, the answer is
   * CAMPAIGN_TERMS_CHANGED. Agreeing again changes the commitment; the answer then has a new id.
   */
  @ApiOperation({ summary: 'Agree to a campaign' })
  @ApiResult(SellerCampaignResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'SELLER_CAMPAIGN_NOT_FOUND',
    'CAMPAIGN_NOT_OPEN',
    'CAMPAIGN_TERMS_CHANGED',
    'CAMPAIGN_COMMITMENT_TOO_LOW',
    'COUPON_EXPIRED',
  )
  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CAMPAIGN_ACCEPTED')
  async accept(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: AcceptCampaignDto,
  ) {
    const row = await this.campaigns.accept(
      sellerActor(user),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(SellerCampaignResource.transform(row));
  }

  /** { reason? } — only an invitation. */
  @ApiOperation({ summary: 'Decline a campaign' })
  @ApiResult(SellerCampaignResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'SELLER_CAMPAIGN_NOT_FOUND',
    'CAMPAIGN_NOT_OPEN',
  )
  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CAMPAIGN_DECLINED')
  async decline(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: LeaveCampaignDto,
  ) {
    const row = await this.campaigns.leave(
      sellerActor(user),
      parseId(id),
      dto,
      CouponAgreementStatus.INVITED,
    );
    return ResponseBuilder.success(SellerCampaignResource.transform(row));
  }

  /** { reason? } — new orders no longer get the coupon on the seller's items; placed ones keep it. */
  @ApiOperation({ summary: 'Leave a campaign' })
  @ApiResult(SellerCampaignResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'SELLER_CAMPAIGN_NOT_FOUND',
    'CAMPAIGN_NOT_OPEN',
  )
  @Post(':id/leave')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CAMPAIGN_LEFT')
  async leave(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: LeaveCampaignDto,
  ) {
    const row = await this.campaigns.leave(
      sellerActor(user),
      parseId(id),
      dto,
      CouponAgreementStatus.ACCEPTED,
    );
    return ResponseBuilder.success(SellerCampaignResource.transform(row));
  }
}

@Module({
  imports: [SellerAuthModule, CouponsModule],
  controllers: [SellerCampaignsController],
  providers: [SellerCampaignsService],
})
export class SellerCampaignsModule {}
