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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { UploadedFileLike } from '@/common/storage/kyc-file-storage.service';
import {
  ApiFileResponse,
  ApiFileUpload,
  ApiResult,
} from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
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
import {
  AgreementResource,
  AgreementVersionResource,
  BankAccountResource,
  CategoryOptionResource,
  DocumentRefResource,
  DocumentResource,
  GstRegistrationResource,
  KycProfileResource,
  KycRequirementsResource,
  KycStatusResource,
  OnboardingStatusResource,
  PincodeResource,
  SellerCategoryResource,
  StoredFileResource,
  WarehouseResource,
} from './kyc.resource';

const KycAccess = () =>
  applyDecorators(
    ApiBearerAuth('seller'),
    UseGuards(SellerJwtAuthGuard, PermissionsGuard),
    RequirePermissions('seller.kyc.manage'),
  );

const sellerContext = (user: AuthenticatedSellerUser): SellerContext => ({
  sellerId: user.seller.id,
  userId: user.id,
});

/**
 * Seller onboarding (KYC). Flow:
 * profile → gst-registrations → documents/upload + documents → account → warehouse
 * → categories → agreement → status (checklist) → submit
 */
@ApiTags('Seller / KYC')
@Controller('kyc')
export class SellerKycController {
  constructor(private readonly kyc: SellerKycService) {}

  @ApiOperation({ summary: 'Save business details' })
  @ApiResult(KycProfileResource)
  @KycAccess()
  @Post('profile')
  @SuccessMessage('BUSINESS_DETAILS_SAVED')
  async saveProfile(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycProfileDto,
  ) {
    const seller = await this.kyc.saveProfile(sellerContext(user), dto);
    return ResponseBuilder.success(KycProfileResource.transform(seller));
  }

  @ApiOperation({ summary: 'List GST registrations' })
  @ApiResult(GstRegistrationResource, { list: true })
  @KycAccess()
  @Get('gst-registrations')
  @SuccessMessage('GST_DETAILS_LOADED')
  async listGst(@CurrentUser() user: AuthenticatedSellerUser) {
    const rows = await this.kyc.listGstRegistrations(sellerContext(user));
    return ResponseBuilder.success(GstRegistrationResource.collection(rows));
  }

  @ApiOperation({ summary: 'Add a GST registration' })
  @ApiResult(GstRegistrationResource)
  @KycAccess()
  @Post('gst-registrations')
  async addGst(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycGstRegistrationDto,
  ) {
    const { message, data } = await this.kyc.addGstRegistration(
      sellerContext(user),
      dto,
    );
    return ResponseBuilder.success(
      GstRegistrationResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Remove a GST registration' })
  @ApiResult(IdResource)
  @KycAccess()
  @Delete('gst-registrations/:id')
  @SuccessMessage('GST_DETAILS_REMOVED')
  async removeGst(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const reg = await this.kyc.removeGstRegistration(
      sellerContext(user),
      parseId(id),
    );
    return ResponseBuilder.success(IdResource.transform(reg));
  }

  /** multipart/form-data, field "file" — PDF / JPG / PNG / WEBP, max 5 MB. Returns the fileKey. */
  @ApiOperation({ summary: 'Upload KYC evidence for a file key' })
  @ApiFileUpload(true)
  @ApiResult(StoredFileResource)
  @KycAccess()
  @Post('documents/upload')
  @SuccessMessage('FILE_UPLOADED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  async uploadDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    const stored = await this.kyc.uploadDocumentFile(sellerContext(user), file);
    return ResponseBuilder.success(StoredFileResource.transform(stored));
  }

  /** The message names the document, e.g. "PAN card saved." */
  @ApiOperation({ summary: 'Attach an uploaded document' })
  @ApiResult(DocumentResource)
  @KycAccess()
  @Post('documents')
  async saveDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycDocumentDto,
  ) {
    const { message, data } = await this.kyc.saveDocument(
      sellerContext(user),
      dto,
    );
    return ResponseBuilder.success(DocumentResource.transform(data), message);
  }

  /** Preview your own current document. :ref = document id, or a type such as PAN_CARD. */
  @ApiOperation({ summary: 'Download a current KYC document' })
  @ApiFileResponse(true)
  @KycAccess()
  @Get('documents/:ref/file')
  documentFile(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('ref') ref: string,
  ) {
    return this.kyc.getOwnDocumentFile(sellerContext(user), ref);
  }

  /** Withdraw a not-yet-verified document (history is kept). :ref = document id or type. */
  @ApiOperation({ summary: 'Withdraw a document' })
  @ApiResult(DocumentRefResource)
  @KycAccess()
  @Delete('documents/:ref')
  async removeDocument(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('ref') ref: string,
  ) {
    const { message, data } = await this.kyc.removeDocument(
      sellerContext(user),
      ref,
    );
    return ResponseBuilder.success(
      DocumentRefResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Submit bank details' })
  @ApiResult(BankAccountResource)
  @KycAccess()
  @Post('account')
  async saveAccount(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycAccountDto,
  ) {
    const { message, data } = await this.kyc.saveAccount(
      sellerContext(user),
      dto,
    );
    return ResponseBuilder.success(
      BankAccountResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Save a pickup warehouse' })
  @ApiResult(WarehouseResource)
  @KycAccess()
  @Post('warehouse')
  async saveWarehouse(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycWarehouseDto,
  ) {
    const { message, data } = await this.kyc.saveWarehouse(
      sellerContext(user),
      dto,
    );
    return ResponseBuilder.success(WarehouseResource.transform(data), message);
  }

  @ApiOperation({ summary: 'List category options' })
  @ApiResult(CategoryOptionResource, { list: true })
  @KycAccess()
  @Get('categories/options')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  async categoryOptions() {
    const masters = await this.kyc.categoryOptions();
    return ResponseBuilder.success(CategoryOptionResource.collection(masters));
  }

  @ApiOperation({ summary: 'Request categories' })
  @ApiResult(SellerCategoryResource, { list: true })
  @KycAccess()
  @Post('categories')
  @SuccessMessage('CATEGORIES_SAVED')
  async requestCategories(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycCategoriesDto,
  ) {
    const rows = await this.kyc.requestCategories(sellerContext(user), dto);
    return ResponseBuilder.success(SellerCategoryResource.collection(rows));
  }

  @ApiOperation({ summary: 'Get the current agreement' })
  @ApiResult(AgreementVersionResource)
  @KycAccess()
  @Get('agreement')
  @SuccessMessage('AGREEMENT_LOADED')
  currentAgreement() {
    return ResponseBuilder.success(
      AgreementVersionResource.transform(this.kyc.currentAgreement()),
    );
  }

  @ApiOperation({ summary: 'Accept the agreement' })
  @ApiResult(AgreementResource)
  @KycAccess()
  @Post('agreement')
  async acceptAgreement(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycAgreementDto,
    @Req() req: Request,
  ) {
    const { message, data } = await this.kyc.acceptAgreement(
      sellerContext(user),
      dto,
      { ip: req.ip, userAgent: req.headers['user-agent'] },
    );
    return ResponseBuilder.success(AgreementResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Get document requirements' })
  @ApiResult(KycRequirementsResource)
  @KycAccess()
  @Get('requirements')
  @SuccessMessage('REQUIREMENTS_LOADED')
  async requirements(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: KycRequirementsQueryDto,
  ) {
    const result = await this.kyc.getRequirements(sellerContext(user), query);
    return ResponseBuilder.success(KycRequirementsResource.transform(result));
  }

  @ApiOperation({ summary: 'Get the onboarding checklist' })
  @ApiResult(KycStatusResource)
  @KycAccess()
  @Get('status')
  @SuccessMessage('KYC_STATUS_LOADED')
  async getStatus(@CurrentUser() user: AuthenticatedSellerUser) {
    const status = await this.kyc.getStatus(sellerContext(user));
    return ResponseBuilder.success(KycStatusResource.transform(status));
  }

  @ApiOperation({ summary: 'Submit KYC for review' })
  @ApiResult(OnboardingStatusResource)
  @KycAccess()
  @Post('submit')
  @SuccessMessage('KYC_SUBMITTED')
  async submitKyc(@CurrentUser() user: AuthenticatedSellerUser) {
    const status = await this.kyc.submitKyc(sellerContext(user));
    return ResponseBuilder.success(OnboardingStatusResource.transform(status));
  }

  @ApiOperation({ summary: 'Look up a pincode' })
  @ApiResult(PincodeResource)
  @Get('pincode/:pincode')
  @SuccessMessage('PINCODE_LOADED')
  async getPincodeInfo(@Param('pincode') pincode: string) {
    const info = await this.kyc.getPincodeInfo(pincode);
    return ResponseBuilder.success(PincodeResource.transform(info));
  }
}

/** Pickup / return locations after onboarding, and the same-day program request. */
@ApiTags('Seller / Warehouse')
@Controller('warehouses')
@ApiBearerAuth('seller')
@UseGuards(SellerJwtAuthGuard, PermissionsGuard)
@RequirePermissions('warehouse.manage')
export class SellerWarehouseController {
  constructor(private readonly kyc: SellerKycService) {}

  @ApiOperation({ summary: 'List warehouses' })
  @ApiResult(WarehouseResource, { list: true })
  @Get()
  @SuccessMessage('WAREHOUSES_LOADED')
  async list(@CurrentUser() user: AuthenticatedSellerUser) {
    const rows = await this.kyc.listWarehouses(sellerContext(user));
    return ResponseBuilder.success(WarehouseResource.collection(rows));
  }

  @ApiOperation({ summary: 'Add a warehouse' })
  @ApiResult(WarehouseResource)
  @Post()
  async create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: KycWarehouseDto,
  ) {
    const { message, data } = await this.kyc.saveWarehouse(
      sellerContext(user),
      dto,
    );
    return ResponseBuilder.success(WarehouseResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Edit a warehouse' })
  @ApiResult(WarehouseResource)
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    const { message, data } = await this.kyc.updateWarehouse(
      sellerContext(user),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(WarehouseResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Request same-day approval' })
  @ApiResult(WarehouseResource)
  @Post(':id/same-day-request')
  @SuccessMessage('SAME_DAY_REQUESTED')
  async requestSameDay(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: SameDayRequestDto,
  ) {
    const warehouse = await this.kyc.requestSameDay(
      sellerContext(user),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(WarehouseResource.transform(warehouse));
  }
}
