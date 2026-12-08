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
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import {
  BankAccountResource,
  DocumentResource,
  GstRegistrationResource,
  SellerCategoryResource,
  WarehouseResource,
} from '@/modules/seller/kyc/kyc.resource';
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
  ServiceAreasDto,
  VerificationDecisionDto,
} from './dto';
import {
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
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions(...permissions),
  );

const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: BigInt(admin.id),
});

/**
 * Seller KYC review. Reviewer (seller.kyc.review): start review, verify items, request correction.
 * Approver (seller.kyc.approve): final approve / reject.
 * Routes without @SuccessMessage build a specific message in the service (e.g. "PAN card verified.").
 */
@Controller('sellers')
export class AdminSellerReviewController {
  constructor(private readonly review: SellerReviewService) {}

  /** ?page &limit &onboardingStatus &q — `data.sellers` with `meta` / `link` for paging. */
  @AdminAccess('seller.kyc.read')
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

  @AdminAccess('seller.kyc.read')
  @Get(':id')
  @SuccessMessage('SELLER_LOADED')
  async detail(@Param('id') id: string) {
    const detail = await this.review.getSellerDetail(parseId(id));
    return ResponseBuilder.success(AdminSellerDetailResource.transform(detail));
  }

  @AdminAccess('seller.kyc.read')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.review')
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

  @AdminAccess('seller.kyc.approve')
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

  @AdminAccess('seller.kyc.approve')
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

/** Same-day program approvals and the pincode coverage of each warehouse. */
@Controller('warehouses')
export class AdminWarehouseController {
  constructor(private readonly ops: SameDayOpsService) {}

  /** ?page &limit &sameDayStatus — `data.warehouses` with `meta` / `link` for paging. */
  @AdminAccess('warehouse.same_day.manage')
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

  @AdminAccess('warehouse.same_day.manage')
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

  @AdminAccess('warehouse.same_day.manage')
  @Get(':id/service-areas')
  @SuccessMessage('SERVICE_AREAS_LOADED')
  async serviceAreas(@Param('id') id: string) {
    const rows = await this.ops.listServiceAreas(parseId(id));
    return ResponseBuilder.success(ServiceAreaResource.collection(rows));
  }

  @AdminAccess('warehouse.same_day.manage')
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
  imports: [AdminAuthModule],
  controllers: [AdminSellerReviewController, AdminWarehouseController],
  providers: [SellerReviewService, SameDayOpsService],
})
export class AdminSellerReviewModule {}
