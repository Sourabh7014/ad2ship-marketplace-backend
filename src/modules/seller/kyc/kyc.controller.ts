import {
  applyDecorators,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { SuccessMessage } from '@/common/messages/app-error';
import { UploadedFileLike } from '@/common/storage/kyc-file-storage.service';
import { parseId } from '@/common/utils/ids';
import { SellerJwtAuthGuard } from '../auth/jwt-auth.guard';
import { SellerContext, SellerKycService } from './kyc.service';
import { KycProfileDto } from './dto/kyc-profile.dto';
import { KycGstRegistrationDto } from './dto/kyc-gst-registration.dto';
import { KycDocumentDto } from './dto/kyc-document.dto';
import { KycAccountDto } from './dto/kyc-account.dto';
import {
  KycWarehouseDto,
  SameDayRequestDto,
  UpdateWarehouseDto,
} from './dto/kyc-warehouse.dto';
import {
  KycAgreementDto,
  KycCategoriesDto,
  KycRequirementsQueryDto,
} from './dto/kyc-misc.dto';

const KycAccess = () =>
  applyDecorators(
    UseGuards(SellerJwtAuthGuard, PermissionsGuard),
    RequirePermissions('seller.kyc.manage'),
  );

const sellerContext = (user: AuthenticatedSellerUser): SellerContext => ({
  sellerId: BigInt(user.seller.id),
  userId: BigInt(user.id),
});

/**
 * Seller onboarding (KYC). Flow:
 * profile → gst-registrations → documents/upload + documents → account → warehouse
 * → categories → agreement → status (checklist) → submit
 */
@Controller('seller-api/kyc')
export class SellerKycController {
  constructor(private readonly kyc: SellerKycService) {}

  @KycAccess()
  @Post('profile')
  @SuccessMessage('BUSINESS_DETAILS_SAVED')
  saveProfile(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycProfileDto,
  ) {
    return this.kyc.saveProfile(sellerContext(user), dto);
  }

  @KycAccess()
  @Get('gst-registrations')
  @SuccessMessage('GST_DETAILS_LOADED')
  listGst(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.kyc.listGstRegistrations(sellerContext(user));
  }

  @KycAccess()
  @Post('gst-registrations')
  @SuccessMessage('GST_DETAILS_ADDED')
  addGst(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycGstRegistrationDto,
  ) {
    return this.kyc.addGstRegistration(sellerContext(user), dto);
  }

  @KycAccess()
  @Delete('gst-registrations/:id')
  @SuccessMessage('GST_DETAILS_REMOVED')
  removeGst(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return this.kyc.removeGstRegistration(sellerContext(user), parseId(id));
  }

  /** multipart/form-data, field "file" — PDF / JPG / PNG / WEBP, max 5 MB. Returns the fileKey. */
  @KycAccess()
  @Post('documents/upload')
  @SuccessMessage('FILE_UPLOADED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  uploadDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    return this.kyc.uploadDocumentFile(sellerContext(user), file);
  }

  /** The message names the document, e.g. "PAN card saved." */
  @KycAccess()
  @Post('documents')
  saveDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycDocumentDto,
  ) {
    return this.kyc.saveDocument(sellerContext(user), dto);
  }

  /** Preview your own current document. :ref = document id, or a type such as PAN_CARD. */
  @KycAccess()
  @Get('documents/:ref/file')
  documentFile(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('ref') ref: string,
  ) {
    return this.kyc.getOwnDocumentFile(sellerContext(user), ref);
  }

  /** Withdraw a not-yet-verified document (history is kept). :ref = document id or type. */
  @KycAccess()
  @Delete('documents/:ref')
  removeDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('ref') ref: string,
  ) {
    return this.kyc.removeDocument(sellerContext(user), ref);
  }

  @KycAccess()
  @Post('account')
  @SuccessMessage('BANK_ACCOUNT_SAVED')
  saveAccount(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycAccountDto,
  ) {
    return this.kyc.saveAccount(sellerContext(user), dto);
  }

  @KycAccess()
  @Post('warehouse')
  @SuccessMessage('WAREHOUSE_SAVED')
  saveWarehouse(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycWarehouseDto,
  ) {
    return this.kyc.saveWarehouse(sellerContext(user), dto);
  }

  @KycAccess()
  @Get('categories/options')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  categoryOptions() {
    return this.kyc.categoryOptions();
  }

  @KycAccess()
  @Post('categories')
  @SuccessMessage('CATEGORIES_SAVED')
  requestCategories(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycCategoriesDto,
  ) {
    return this.kyc.requestCategories(sellerContext(user), dto);
  }

  @KycAccess()
  @Get('agreement')
  @SuccessMessage('AGREEMENT_LOADED')
  currentAgreement() {
    return this.kyc.currentAgreement();
  }

  @KycAccess()
  @Post('agreement')
  @SuccessMessage('AGREEMENT_ACCEPTED')
  acceptAgreement(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycAgreementDto,
    @Req() req: Request,
  ) {
    return this.kyc.acceptAgreement(sellerContext(user), dto, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @KycAccess()
  @Get('requirements')
  @SuccessMessage('REQUIREMENTS_LOADED')
  requirements(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: KycRequirementsQueryDto,
  ) {
    return this.kyc.getRequirements(sellerContext(user), query);
  }

  @KycAccess()
  @Get('status')
  @SuccessMessage('KYC_STATUS_LOADED')
  getStatus(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.kyc.getStatus(sellerContext(user));
  }

  @KycAccess()
  @Post('submit')
  @SuccessMessage('KYC_SUBMITTED')
  submitKyc(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.kyc.submitKyc(sellerContext(user));
  }

  @Get('pincode/:pincode')
  @SuccessMessage('PINCODE_LOADED')
  getPincodeInfo(@Param('pincode') pincode: string) {
    return this.kyc.getPincodeInfo(pincode);
  }
}

/** Pickup / return locations after onboarding, and the same-day program request. */
@Controller('seller-api/warehouses')
@UseGuards(SellerJwtAuthGuard, PermissionsGuard)
@RequirePermissions('warehouse.manage')
export class SellerWarehouseController {
  constructor(private readonly kyc: SellerKycService) {}

  @Get()
  @SuccessMessage('WAREHOUSES_LOADED')
  list(@CurrentUser() user: AuthenticatedSellerUser) {
    return this.kyc.listWarehouses(sellerContext(user));
  }

  @Post()
  @SuccessMessage('WAREHOUSE_SAVED')
  create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycWarehouseDto,
  ) {
    return this.kyc.saveWarehouse(sellerContext(user), dto);
  }

  @Patch(':id')
  @SuccessMessage('WAREHOUSE_UPDATED')
  update(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.kyc.updateWarehouse(sellerContext(user), parseId(id), dto);
  }

  @Post(':id/same-day-request')
  @SuccessMessage('SAME_DAY_REQUESTED')
  requestSameDay(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: SameDayRequestDto,
  ) {
    return this.kyc.requestSameDay(sellerContext(user), parseId(id), dto);
  }
}
