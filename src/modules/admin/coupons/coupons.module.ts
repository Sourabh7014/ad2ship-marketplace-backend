import { OwnedCouponService } from '@/modules/seller/coupons/owned.service';
import { CouponDecisionDto } from '@/modules/seller/coupons/dto';
import { PrismaService } from '@/database/prisma.service';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import {
  CouponReportsService,
  toCsv,
} from '@/modules/coupons/coupon-reports.service';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import { CouponsModule } from '@/modules/coupons/coupons.module';
import {
  AdminCouponAgreementResource,
  CouponAlertResource,
  CouponBudgetStateResource,
  CouponDayReportResource,
  CouponImpactResource,
  CouponRedemptionResource,
  CouponReportResource,
  CouponResource,
} from './coupons.resource';
import { CouponsService } from './coupons.service';
import {
  AgreementListQueryDto,
  AlertListQueryDto,
  CouponListQueryDto,
  CouponReportExportQueryDto,
  CouponReportQueryDto,
  CreateCouponDto,
  InviteSellerDto,
  PageQueryDto,
  UpdateCouponDto,
} from './dto';

/** Coupons. Reading needs coupon.read, changing coupon.manage. */
@ApiTags('Admin / Coupons')
@Controller('coupons')
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  /** ?q &state &fundedBy &sellerId &page &limit — `data.coupons`, newest first. */
  @ApiOperation({ summary: 'List coupons' })
  @ApiResult(CouponResource, { page: 'coupons' })
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get()
  @SuccessMessage('COUPONS_LOADED')
  async list(@Query() query: CouponListQueryDto) {
    const { data, meta } = await this.coupons.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(CouponResource.collection(data), meta, 'coupons')
      .build();
  }

  /** It is off until it is activated. Sellers who are to pay for it are invited at once. */
  @ApiOperation({ summary: 'Create a coupon' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_TARGET_INVALID',
    'COUPON_REWARD_INVALID',
    'COUPON_CODE_INVALID',
    'COUPON_PERCENT_INVALID',
    'COUPON_SELLER_REQUIRED',
    'COUPON_ONE_SELLER',
    'COUPON_SHARE_REQUIRED',
    'COUPON_SHIPPING_FUNDING',
    'DATE_RANGE_INVALID',
    'SELLER_NOT_FOUND',
    'BRAND_NOT_FOUND',
    'CATEGORY_NOT_FOUND',
    'COUPON_CODE_TAKEN',
  )
  @AdminAccess(ADMIN_PERMISSION.COUPON_MANAGE)
  @Post()
  @SuccessMessage('COUPON_CREATED')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCouponDto,
  ) {
    const row = await this.coupons.create(adminContext(admin), dto);
    return ResponseBuilder.success(CouponResource.transform(row));
  }

  @ApiOperation({ summary: 'Get a coupon' })
  @ApiResult(CouponResource)
  @ApiErrors('INVALID_ID', 'COUPON_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get(':id')
  @SuccessMessage('COUPON_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.coupons.detail(parseId(id));
    return ResponseBuilder.success(CouponResource.transform(row));
  }

  /**
   * Once it was used, its code, discount, funding and targets are fixed. Changed terms raise the
   * version, and sellers who pay for it have to agree again.
   */
  @ApiOperation({ summary: 'Update a coupon' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_TARGET_INVALID',
    'COUPON_REWARD_INVALID',
    'COUPON_CODE_INVALID',
    'COUPON_PERCENT_INVALID',
    'COUPON_SELLER_REQUIRED',
    'DATE_RANGE_INVALID',
    'COUPON_NOT_FOUND',
    'SELLER_NOT_FOUND',
    'BRAND_NOT_FOUND',
    'CATEGORY_NOT_FOUND',
    'COUPON_ALREADY_USED',
    'COUPON_USAGE_TOO_LOW',
    'COUPON_CODE_TAKEN',
  )
  @AdminAccess(ADMIN_PERMISSION.COUPON_MANAGE)
  @Patch(':id')
  @SuccessMessage('COUPON_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCouponDto,
  ) {
    const row = await this.coupons.update(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(CouponResource.transform(row));
  }

  @ApiOperation({ summary: 'Turn a coupon on' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'COUPON_EXPIRED',
    'COUPON_NO_AGREEMENT',
    'COUPON_REVIEW_CONFLICT',
  )
  @AdminAccess(ADMIN_PERMISSION.COUPON_MANAGE)
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('COUPON_ACTIVATED')
  async activate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const row = await this.coupons.activate(adminContext(admin), parseId(id));
    return ResponseBuilder.success(CouponResource.transform(row));
  }

  /** Orders that already use it keep their discount. */
  @ApiOperation({ summary: 'Turn a coupon off' })
  @ApiResult(CouponResource)
  @ApiErrors('INVALID_ID', 'COUPON_NOT_FOUND', 'COUPON_REVIEW_CONFLICT')
  @AdminAccess(ADMIN_PERMISSION.COUPON_MANAGE)
  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('COUPON_DEACTIVATED')
  async deactivate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const row = await this.coupons.deactivate(adminContext(admin), parseId(id));
    return ResponseBuilder.success(CouponResource.transform(row));
  }

  /** ?page &limit — `data.redemptions`, newest first. */
  @ApiOperation({ summary: 'List the orders that used a coupon' })
  @ApiResult(CouponRedemptionResource, { page: 'redemptions' })
  @ApiErrors('VALIDATION_FAILED', 'COUPON_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get(':id/redemptions')
  @SuccessMessage('COUPON_REDEMPTIONS_LOADED')
  async redemptions(@Param('id') id: string, @Query() query: PageQueryDto) {
    const { data, meta } = await this.coupons.redemptions(parseId(id), query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        CouponRedemptionResource.collection(data),
        meta,
        'redemptions',
      )
      .build();
  }

  /** ?status &page &limit — `data.agreements`: who agreed to pay, up to how much, and what is spent. */
  @ApiOperation({ summary: 'List the seller agreements of a coupon' })
  @ApiResult(AdminCouponAgreementResource, { page: 'agreements' })
  @ApiErrors('VALIDATION_FAILED', 'COUPON_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get(':id/agreements')
  @SuccessMessage('COUPON_AGREEMENTS_LOADED')
  async agreements(
    @Param('id') id: string,
    @Query() query: AgreementListQueryDto,
  ) {
    const { data, meta } = await this.coupons.sellerAgreements(
      parseId(id),
      query,
    );
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminCouponAgreementResource.collection(data),
        meta,
        'agreements',
      )
      .build();
  }

  /** { sellerId } — ask a seller again who declined or left. New sellers are invited by themselves. */
  @ApiOperation({ summary: 'Invite a seller again' })
  @ApiResult(AdminCouponAgreementResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'CAMPAIGN_SELLER_NOT_INCLUDED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_NOT_FOUND',
    'CAMPAIGN_ALREADY_INVITED',
  )
  @AdminAccess(ADMIN_PERMISSION.COUPON_MANAGE)
  @Post(':id/agreements')
  @SuccessMessage('COUPON_SELLER_INVITED')
  async invite(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: InviteSellerDto,
  ) {
    const row = await this.coupons.invite(
      adminContext(admin),
      parseId(id),
      dto.sellerId,
    );
    return ResponseBuilder.success(AdminCouponAgreementResource.transform(row));
  }

  /** Reserved, confirmed, reversed and remaining money of the campaign, today, and every funder. */
  @ApiOperation({ summary: 'Get the budget of a coupon' })
  @ApiResult(CouponBudgetStateResource)
  @ApiErrors('INVALID_ID', 'COUPON_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get(':id/budget')
  @SuccessMessage('COUPON_BUDGET_LOADED')
  async budget(@Param('id') id: string) {
    const data = await this.coupons.budget(parseId(id));
    return ResponseBuilder.success(CouponBudgetStateResource.transform(data));
  }

  /** ?page &limit of the covered items. Show it before the coupon is activated. */
  @ApiOperation({ summary: 'Estimate a coupon per item' })
  @ApiResult(CouponImpactResource, { paged: true })
  @ApiErrors('VALIDATION_FAILED', 'COUPON_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get(':id/impact')
  @SuccessMessage('COUPON_IMPACT_LOADED')
  async impact(@Param('id') id: string, @Query() query: PageQueryDto) {
    const { data, meta } = await this.coupons.impact(parseId(id), query);
    return ResponseBuilder.pagedObject(
      CouponImpactResource.transform(data),
      meta,
    );
  }
}

/** Budgets that reached one of their alert percentages. */
@ApiTags('Admin / Coupons')
@Controller('coupon-alerts')
export class AdminCouponAlertsController {
  constructor(private readonly coupons: CouponsService) {}

  /** ?seen &page &limit — `data.alerts`, newest first. */
  @ApiOperation({ summary: 'List coupon budget alerts' })
  @ApiResult(CouponAlertResource, { page: 'alerts' })
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get()
  @SuccessMessage('COUPON_ALERTS_LOADED')
  async list(@Query() query: AlertListQueryDto) {
    const { data, meta } = await this.coupons.alerts(query);
    return ResponseBuilder.asSuccess()
      .withPagination(CouponAlertResource.collection(data), meta, 'alerts')
      .build();
  }

  @ApiOperation({ summary: 'Mark a budget alert as seen' })
  @ApiResult(CouponAlertResource)
  @ApiErrors('INVALID_ID', 'COUPON_ALERT_NOT_FOUND')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Post(':id/seen')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('COUPON_ALERT_SEEN')
  async seen(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const row = await this.coupons.markAlertSeen(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(CouponAlertResource.transform(row));
  }
}

const CSV_COLUMNS = [
  { key: 'code', title: 'Code' },
  { key: 'title', title: 'Title' },
  { key: 'fundedBy', title: 'Funding' },
  { key: 'uses', title: 'Uses' },
  { key: 'orders', title: 'Orders' },
  { key: 'customers', title: 'Customers' },
  { key: 'eligibleSales', title: 'Eligible sales' },
  { key: 'grossDiscount', title: 'Gross discount' },
  { key: 'shippingDiscount', title: 'Of it: delivery' },
  { key: 'sellerFunded', title: 'Paid by sellers' },
  { key: 'platformFunded', title: 'Paid by Ad2Ship' },
  { key: 'otherFunded', title: 'Paid by others' },
  { key: 'reversed', title: 'Reversed' },
  { key: 'netDiscount', title: 'Net discount' },
  { key: 'totalBudget', title: 'Budget' },
  { key: 'remainingBudget', title: 'Budget left' },
];

/** What coupons cost and sold, from recorded orders. Needs coupon.read; sellers never get these. */
@ApiTags('Admin / Coupons')
@Controller('coupon-reports')
export class AdminCouponReportsController {
  constructor(private readonly reports: CouponReportsService) {}

  /** ?from &to &couponId &fundedBy &page &limit — `data.coupons` and `data.totals`. */
  @ApiOperation({ summary: 'Get the coupon report' })
  @ApiResult(CouponReportResource, {
    page: 'coupons',
    extra: { totals: { $ref: getSchemaPath(CouponDayReportResource) } },
  })
  @ApiExtraModels(CouponDayReportResource)
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get()
  @SuccessMessage('COUPON_REPORT_LOADED')
  async coupons(@Query() query: CouponReportQueryDto) {
    const { data, meta, totals } = await this.reports.coupons(
      query,
      query.page,
      query.limit,
    );
    return ResponseBuilder.asSuccess()
      .withData({ totals: CouponDayReportResource.transform(totals) })
      .withPagination(CouponReportResource.collection(data), meta, 'coupons')
      .build();
  }

  /** The same filters — `data.days`, newest first, at most 366. */
  @ApiOperation({ summary: 'Get the coupon report per day' })
  @ApiResult(CouponDayReportResource, { list: true, key: 'days' })
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get('days')
  @SuccessMessage('COUPON_REPORT_LOADED')
  async days(@Query() query: CouponReportQueryDto) {
    const rows = await this.reports.days(query);
    return ResponseBuilder.success({
      days: CouponDayReportResource.collection(rows),
    });
  }

  /** The report as a CSV file; ?page for the next part when there are more than ?limit coupons. */
  @ApiOperation({ summary: 'Export the coupon report' })
  @ApiOkResponse({
    description: 'CSV file, UTF-8, one line per coupon.',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.COUPON_READ)
  @Get('export')
  async export(@Query() query: CouponReportExportQueryDto) {
    const page = query.page ?? 1;
    const { data } = await this.reports.coupons(
      query,
      page,
      query.limit ?? 1000,
    );
    // The mark in front makes spreadsheets read the file as UTF-8.
    const file = Buffer.from('\ufeff' + toCsv(CSV_COLUMNS, data), 'utf8');
    return new StreamableFile(file, {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="coupon-report-${page}.csv"`,
    });
  }
}

@ApiTags('Admin / Coupons')
@Controller('coupons')
@AdminAccess(ADMIN_PERMISSION.COUPON_REVIEW)
export class CouponReviewsController {
  constructor(
    private readonly db: PrismaService,
    private readonly owned: OwnedCouponService,
    private readonly audit: AdminAuditService,
  ) {}
  private async decide(
    user: AuthenticatedAdminUser,
    id: string,
    action: 'approve' | 'reject' | 'suspend' | 'cancel',
    body: CouponDecisionDto,
  ) {
    const actor = adminContext(user);
    const row = await this.db.$transaction(async (tx) => {
      const next = await this.owned.change(tx, actor, id, action, body);
      await this.audit.record(
        actor,
        {
          action: 'COUPON_' + action.toUpperCase(),
          entityType: 'coupon',
          entityId: id,
          reason: body.reason,
          changes: {
            version: body.version,
            review: next.review,
            suspended: next.suspended,
          },
        },
        tx,
      );
      return next;
    });
    return ResponseBuilder.success(CouponResource.transform(row));
  }
  @ApiOperation({
    summary: 'Approve a seller coupon with a reason (also lifts suspension)',
  })
  @ApiResult(CouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/approve')
  @HttpCode(200)
  @SuccessMessage('COUPON_UPDATED')
  approve(
    @CurrentUser() user: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() body: CouponDecisionDto,
  ) {
    return this.decide(user, parseId(id), 'approve', body);
  }
  @ApiOperation({ summary: 'Reject a seller coupon with a reason' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/reject')
  @HttpCode(200)
  @SuccessMessage('COUPON_UPDATED')
  reject(
    @CurrentUser() user: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() body: CouponDecisionDto,
  ) {
    return this.decide(user, parseId(id), 'reject', body);
  }
  @ApiOperation({ summary: 'Suspend a seller coupon with a reason' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/suspend')
  @HttpCode(200)
  @SuccessMessage('COUPON_UPDATED')
  suspend(
    @CurrentUser() user: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() body: CouponDecisionDto,
  ) {
    return this.decide(user, parseId(id), 'suspend', body);
  }
  @ApiOperation({ summary: 'Cancel a seller coupon with a reason' })
  @ApiResult(CouponResource)
  @ApiErrors(
    'INVALID_ID',
    'COUPON_NOT_FOUND',
    'VALIDATION_FAILED',
    'COUPON_REVIEW_CONFLICT',
    'COUPON_EXPIRED',
  )
  @Post(':id/cancel')
  @HttpCode(200)
  @SuccessMessage('COUPON_UPDATED')
  cancel(
    @CurrentUser() user: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() body: CouponDecisionDto,
  ) {
    return this.decide(user, parseId(id), 'cancel', body);
  }
}
@Module({
  imports: [AdminAuthModule, AdminAuditModule, CouponsModule],
  controllers: [
    CouponReviewsController,
    AdminCouponsController,
    AdminCouponAlertsController,
    AdminCouponReportsController,
  ],
  providers: [CouponsService],
})
export class AdminCouponsModule {}
