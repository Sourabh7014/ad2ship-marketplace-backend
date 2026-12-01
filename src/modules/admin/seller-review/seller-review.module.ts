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
@Controller('admin-api/sellers')
export class AdminSellerReviewController {
  constructor(private readonly review: SellerReviewService) {}

  @AdminAccess('seller.kyc.read')
  @Get()
  @SuccessMessage('SELLERS_LOADED')
  list(@Query() query: ListSellersQueryDto) {
    return this.review.listSellers(query);
  }

  @AdminAccess('seller.kyc.read')
  @Get(':id')
  @SuccessMessage('SELLER_LOADED')
  detail(@Param('id') id: string) {
    return this.review.getSellerDetail(parseId(id));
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
  revealBankAccount(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('bankAccountId') bankAccountId: string,
  ) {
    return this.review.revealBankAccountNumber(
      adminContext(admin),
      parseId(id),
      parseId(bankAccountId, 'bankAccountId'),
    );
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/start-review')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REVIEW_STARTED')
  startReview(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    return this.review.startReview(adminContext(admin), parseId(id));
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/documents/:documentId/verify')
  @HttpCode(HttpStatus.OK)
  verifyDocument(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    return this.review.verifyDocument(
      adminContext(admin),
      parseId(id),
      parseId(documentId, 'documentId'),
      dto,
    );
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/bank-accounts/:bankAccountId/verify')
  @HttpCode(HttpStatus.OK)
  verifyBankAccount(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('bankAccountId') bankAccountId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    return this.review.verifyBankAccount(
      adminContext(admin),
      parseId(id),
      parseId(bankAccountId, 'bankAccountId'),
      dto,
    );
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/gst-registrations/:gstId/verify')
  @HttpCode(HttpStatus.OK)
  verifyGst(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('gstId') gstId: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    return this.review.verifyGstRegistration(
      adminContext(admin),
      parseId(id),
      parseId(gstId, 'gstId'),
      dto,
    );
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/categories/:sellerCategoryId/decision')
  @HttpCode(HttpStatus.OK)
  decideCategory(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('sellerCategoryId') sellerCategoryId: string,
    @Body() dto: CategoryDecisionDto,
  ) {
    return this.review.decideCategory(
      adminContext(admin),
      parseId(id),
      parseId(sellerCategoryId, 'sellerCategoryId'),
      dto,
    );
  }

  @AdminAccess('seller.kyc.review')
  @Post(':id/request-correction')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CORRECTION_REQUESTED')
  requestCorrection(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReasonDto,
  ) {
    return this.review.requestCorrection(adminContext(admin), parseId(id), dto);
  }

  @AdminAccess('seller.kyc.approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('SELLER_APPROVED')
  approve(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: OptionalReasonDto,
  ) {
    return this.review.approve(adminContext(admin), parseId(id), dto);
  }

  @AdminAccess('seller.kyc.approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('SELLER_REJECTED')
  reject(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReasonDto,
  ) {
    return this.review.reject(adminContext(admin), parseId(id), dto);
  }
}

/** Same-day program approvals and the pincode coverage of each warehouse. */
@Controller('admin-api/warehouses')
export class AdminWarehouseController {
  constructor(private readonly ops: SameDayOpsService) {}

  @AdminAccess('warehouse.same_day.manage')
  @Get()
  @SuccessMessage('WAREHOUSES_LOADED')
  list(@Query() query: ListWarehousesQueryDto) {
    return this.ops.listWarehouses(query);
  }

  @AdminAccess('warehouse.same_day.manage')
  @Post(':id/same-day-decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: SameDayDecisionDto,
  ) {
    return this.ops.decide(adminContext(admin), parseId(id), dto);
  }

  @AdminAccess('warehouse.same_day.manage')
  @Get(':id/service-areas')
  @SuccessMessage('SERVICE_AREAS_LOADED')
  serviceAreas(@Param('id') id: string) {
    return this.ops.listServiceAreas(parseId(id));
  }

  @AdminAccess('warehouse.same_day.manage')
  @Put(':id/service-areas')
  replaceServiceAreas(@Param('id') id: string, @Body() dto: ServiceAreasDto) {
    return this.ops.replaceServiceAreas(parseId(id), dto);
  }
}

@Module({
  imports: [AdminAuthModule],
  controllers: [AdminSellerReviewController, AdminWarehouseController],
  providers: [SellerReviewService, SameDayOpsService],
})
export class AdminSellerReviewModule {}
