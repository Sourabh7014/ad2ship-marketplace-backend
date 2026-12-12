import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminSellerRefResource } from '../catalog/catalog.resource';
import {
  CreatePayoutDto,
  LedgerAdjustmentDto,
  LedgerQueryDto,
  MarkPayoutPaidDto,
  PayoutListQueryDto,
  PayoutReasonDto,
} from './dto';
import {
  AdminLedgerEntryResource,
  AdminPayoutDetailResource,
  AdminPayoutResource,
} from './payouts.resource';
import { AdminPayoutsService } from './payouts.service';

/** Seller payouts. Every route needs payout.release. */
@Controller('payouts')
@AdminAccess(ADMIN_PERMISSION.PAYOUT_RELEASE)
export class AdminPayoutsController {
  constructor(private readonly payouts: AdminPayoutsService) {}

  /** ?status &sellerId &page &limit — `data.payouts`. */
  @Get()
  @SuccessMessage('PAYOUTS_LOADED')
  async list(@Query() query: PayoutListQueryDto) {
    const { data, meta } = await this.payouts.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminPayoutResource.collection(data), meta, 'payouts')
      .build();
  }

  @Get(':id')
  @SuccessMessage('PAYOUT_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.payouts.detail(parseId(id));
    return ResponseBuilder.success(AdminPayoutDetailResource.transform(row));
  }

  /** { sellerId, note? } — the seller's whole payable balance. */
  @Post()
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreatePayoutDto,
  ) {
    const { message, data } = await this.payouts.create(
      adminContext(admin),
      dto,
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }

  /** PENDING → PROCESSING (sent to the bank). */
  @Post(':id/initiate')
  @HttpCode(HttpStatus.OK)
  async initiate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const { message, data } = await this.payouts.initiate(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }

  /** { utrNumber, paidAt? } */
  @Post(':id/mark-paid')
  @HttpCode(HttpStatus.OK)
  async markPaid(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: MarkPayoutPaidDto,
  ) {
    const { message, data } = await this.payouts.markPaid(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }

  /** { reason } — the amount goes back to the seller's balance. */
  @Post(':id/mark-failed')
  @HttpCode(HttpStatus.OK)
  async markFailed(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: PayoutReasonDto,
  ) {
    const { message, data } = await this.payouts.markFailed(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }

  /** { reason } — PENDING → ON_HOLD. */
  @Post(':id/hold')
  @HttpCode(HttpStatus.OK)
  async hold(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: PayoutReasonDto,
  ) {
    const { message, data } = await this.payouts.hold(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }

  /** ON_HOLD → PENDING. */
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  async release(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const { message, data } = await this.payouts.release(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(
      AdminPayoutDetailResource.transform(data),
      message,
    );
  }
}

/** A seller's account statement (served under /admin/sellers). Needs payout.release. */
@Controller('sellers')
@AdminAccess(ADMIN_PERMISSION.PAYOUT_RELEASE)
export class AdminSellerLedgerController {
  constructor(private readonly payouts: AdminPayoutsService) {}

  /**
   * ?entryType &page &limit — `data.summary` (balance, payable, onHold as rupee text) and
   * `data.entries`, newest first.
   */
  @Get(':id/ledger')
  @SuccessMessage('LEDGER_LOADED')
  async ledger(@Param('id') id: string, @Query() query: LedgerQueryDto) {
    const { seller, summary, entries, meta } = await this.payouts.ledger(
      parseId(id),
      query,
    );
    return ResponseBuilder.asSuccess()
      .withData({
        seller: AdminSellerRefResource.transform(seller),
        summary,
      })
      .withPagination(
        AdminLedgerEntryResource.collection(entries),
        meta,
        'entries',
      )
      .build();
  }

  /** { direction: CREDIT | DEBIT, amount, note } */
  @Post(':id/ledger/adjustments')
  @SuccessMessage('LEDGER_ADJUSTED')
  async adjust(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: LedgerAdjustmentDto,
  ) {
    const row = await this.payouts.adjust(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminLedgerEntryResource.transform(row));
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminPayoutsController, AdminSellerLedgerController],
  providers: [AdminPayoutsService],
})
export class AdminPayoutsModule {}
