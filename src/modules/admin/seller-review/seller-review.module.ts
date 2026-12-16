import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiFileResponse, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import {
  BankAccountResource,
  DocumentResource,
  GstRegistrationResource,
  SellerCategoryResource,
  WarehouseResource,
} from '@/modules/seller/kyc/kyc.resource';
import { ADMIN_PERMISSION } from '../admin-permissions';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { AdminJwtAuthGuard } from '../auth/admin-jwt.strategy';
import { AdminContext, SellerReviewService } from './seller-review.service';
import { SameDayOpsService } from './same-day-ops.service';
import {
  CategoryDecisionDto,
  ListSellersQueryDto,
  ListWarehousesQueryDto,
  OptionalReasonDto,
  ReasonDto,
  SameDayDecisionDto,
  SellerEventsQueryDto,
  ServiceAreasDto,
  VerificationDecisionDto,
} from './dto';
import {
  AdminOnboardingEventResource,
  AdminSellerDetailResource,
  AdminSellerListItemResource,
  AdminSellerStatusResource,
  AdminWarehouseResource,
  RevealedBankAccountResource,
  ServiceAreaResource,
  ServiceAreaSummaryResource,
} from './seller-review.resource';

const AdminAccess = (...permissions: string[]) =>
  applyDecorators(
    ApiBearerAuth('admin'),
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions(...permissions),
  );

const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: admin.id,
});

/**
 * Seller KYC review. Reviewer (seller.kyc.review): start review, verify items, request correction.
 * Approver (seller.kyc.approve): final approve / reject.
 * Routes without @SuccessMessage build a specific message in the service (e.g. "PAN card verified.").
 */
@ApiTags('Admin / Seller Review')
@Controller('sellers')
export class AdminSellerReviewController {
  constructor(private readonly review: SellerReviewService) {}

  /** ?page &limit &onboardingStatus &q — `data.sellers` with `meta` / `link` for paging. */
  @ApiOperation({ summary: 'Find sellers by review status' })
  @ApiResult(AdminSellerListItemResource, { page: 'sellers' })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get()
  @SuccessMessage('SELLERS_LOADED')
  async list(@Query() query: ListSellersQueryDto) {
    const { data, meta } = await this.review.listSellers(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminSellerListItemResource.collection(data),
        meta,
        'sellers',
      )
      .build();
  }

  @ApiOperation({ summary: 'Get the onboarding checklist and evidence' })
  @ApiResult(AdminSellerDetailResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id')
  @SuccessMessage('SELLER_LOADED')
  async detail(@Param('id') id: string) {
    const detail = await this.review.getSellerDetail(parseId(id));
    return ResponseBuilder.success(AdminSellerDetailResource.transform(detail));
  }

  /** ?page &limit (default 10) — `data.events`, newest first. */
  @ApiOperation({ summary: 'List seller audit history' })
  @ApiResult(AdminOnboardingEventResource, { page: 'events' })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/events')
  @SuccessMessage('SELLER_HISTORY_LOADED')
  async events(@Param('id') id: string, @Query() query: SellerEventsQueryDto) {
    const { data, meta } = await this.review.listEvents(parseId(id), query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminOnboardingEventResource.collection(data),
        meta,
        'events',
      )
      .build();
  }

  @ApiOperation({ summary: 'Download a KYC document' })
  @ApiFileResponse(true)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/documents/:documentId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  documentFile(
    @Param('id') id: string,
    @Param('documentId') documentId: string,
  ) {
    return this.review.documentFile(
      parseId(id),
      parseId(documentId, 'documentId'),
    );
  }

  @ApiOperation({ summary: 'Reveal a bank account number for review' })
  @ApiResult(RevealedBankAccountResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/bank-accounts/:bankAccountId/reveal')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('BANK_NUMBER_SHOWN')
  async revealBankAccount(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('bankAccountId') bankAccountId: string,
  ) {
    const account = await this.review.revealBankAccountNumber(
      adminContext(admin),
      parseId(id),
      parseId(bankAccountId, 'bankAccountId'),
    );
    return ResponseBuilder.success(
      RevealedBankAccountResource.transform(account),
    );
  }

  @ApiOperation({ summary: 'Start a seller review' })
  @ApiResult(AdminSellerStatusResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/start-review')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REVIEW_STARTED')
  async startReview(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const status = await this.review.startReview(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(AdminSellerStatusResource.transform(status));
  }

  @ApiOperation({ summary: 'Record a document decision' })
  @ApiResult(DocumentResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/documents/:documentId/verify')
  @HttpCode(HttpStatus.OK)
  async verifyDocument(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    const { message, data } = await this.review.verifyDocument(
      adminContext(admin),
      parseId(id),
      parseId(documentId, 'documentId'),
      dto,
    );
    return ResponseBuilder.success(DocumentResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Record a bank account decision' })
  @ApiResult(BankAccountResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/bank-accounts/:bankAccountId/verify')
  @HttpCode(HttpStatus.OK)
  async verifyBankAccount(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('bankAccountId') bankAccountId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    const { message, data } = await this.review.verifyBankAccount(
      adminContext(admin),
      parseId(id),
      parseId(bankAccountId, 'bankAccountId'),
      dto,
    );
    return ResponseBuilder.success(
      BankAccountResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Review GST registration' })
  @ApiResult(GstRegistrationResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/gst-registrations/:gstId/verify')
  @HttpCode(HttpStatus.OK)
  async verifyGst(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('gstId') gstId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    const { message, data } = await this.review.verifyGstRegistration(
      adminContext(admin),
      parseId(id),
      parseId(gstId, 'gstId'),
      dto,
    );
    return ResponseBuilder.success(
      GstRegistrationResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Decide category access' })
  @ApiResult(SellerCategoryResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/categories/:sellerCategoryId/decision')
  @HttpCode(HttpStatus.OK)
  async decideCategory(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('sellerCategoryId') sellerCategoryId: string,
    @Body() dto: CategoryDecisionDto,
  ) {
    const { message, data } = await this.review.decideCategory(
      adminContext(admin),
      parseId(id),
      parseId(sellerCategoryId, 'sellerCategoryId'),
      dto,
    );
    return ResponseBuilder.success(
      SellerCategoryResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Ask for onboarding corrections' })
  @ApiResult(AdminSellerStatusResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_REVIEW)
  @Post(':id/request-correction')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CORRECTION_REQUESTED')
  async requestCorrection(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReasonDto,
  ) {
    const status = await this.review.requestCorrection(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminSellerStatusResource.transform(status));
  }

  @ApiOperation({ summary: 'Approve a seller' })
  @ApiResult(AdminSellerStatusResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_APPROVE)
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('SELLER_APPROVED')
  async approve(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: OptionalReasonDto,
  ) {
    const status = await this.review.approve(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminSellerStatusResource.transform(status));
  }

  @ApiOperation({ summary: 'Reject a seller' })
  @ApiResult(AdminSellerStatusResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_APPROVE)
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('SELLER_REJECTED')
  async reject(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReasonDto,
  ) {
    const status = await this.review.reject(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminSellerStatusResource.transform(status));
  }
}

/** Warehouse approval, same-day program approvals and the pincode coverage of each warehouse. */
@ApiTags('Admin / Warehouse')
@Controller('warehouses')
export class AdminWarehouseController {
  constructor(private readonly ops: SameDayOpsService) {}

  /** ?page &limit &sameDayStatus — `data.warehouses` with `meta` / `link` for paging. */
  @ApiOperation({ summary: 'List warehouses' })
  @ApiResult(AdminWarehouseResource, { page: 'warehouses' })
  @AdminAccess(ADMIN_PERMISSION.SAME_DAY_MANAGE)
  @Get()
  @SuccessMessage('WAREHOUSES_LOADED')
  async list(@Query() query: ListWarehousesQueryDto) {
    const { data, meta } = await this.ops.listWarehouses(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminWarehouseResource.collection(data),
        meta,
        'warehouses',
      )
      .build();
  }

  /** Pending verification → active. The approver's permission, as for the seller's KYC. */
  @ApiOperation({ summary: 'Approve a warehouse' })
  @ApiResult(WarehouseResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_APPROVE)
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const { message, data } = await this.ops.approve(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(WarehouseResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Decide a same-day delivery request' })
  @ApiResult(WarehouseResource)
  @AdminAccess(ADMIN_PERMISSION.SAME_DAY_MANAGE)
  @Post(':id/same-day-decision')
  @HttpCode(HttpStatus.OK)
  async decide(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: SameDayDecisionDto,
  ) {
    const { message, data } = await this.ops.decide(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(WarehouseResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Read warehouse service areas' })
  @ApiResult(ServiceAreaResource, { list: true })
  @AdminAccess(ADMIN_PERMISSION.SAME_DAY_MANAGE)
  @Get(':id/service-areas')
  @SuccessMessage('SERVICE_AREAS_LOADED')
  async serviceAreas(@Param('id') id: string) {
    const rows = await this.ops.listServiceAreas(parseId(id));
    return ResponseBuilder.success(ServiceAreaResource.collection(rows));
  }

  @ApiOperation({ summary: 'Replace warehouse service areas' })
  @ApiResult(ServiceAreaSummaryResource)
  @AdminAccess(ADMIN_PERMISSION.SAME_DAY_MANAGE)
  @Put(':id/service-areas')
  async replaceServiceAreas(
    @Param('id') id: string,
    @Body() dto: ServiceAreasDto,
  ) {
    const { message, data } = await this.ops.replaceServiceAreas(
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      ServiceAreaSummaryResource.transform(data),
      message,
    );
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminSellerReviewController, AdminWarehouseController],
  providers: [SellerReviewService, SameDayOpsService],
})
export class AdminSellerReviewModule {}
