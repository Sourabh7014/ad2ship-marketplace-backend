import { IdResource } from '@/common/resources/id.resource';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import {
  CommissionPreviewQueryDto,
  CommissionRuleQueryDto,
  CreateCommissionRuleDto,
  CreateStatutoryRateDto,
  CreateTaxRuleDto,
  EndRuleDto,
  SameDayDeliveryDto,
  StatutoryRateQueryDto,
  TaxPreviewQueryDto,
  TaxRuleQueryDto,
  UpdateCommissionRuleDto,
} from './dto';
import {
  CommissionPreviewResource,
  CommissionRuleResource,
  SameDayDeliveryResource,
  StatutoryRateResource,
  TaxPreviewResource,
  TaxRuleResource,
} from './settings.resource';
import { AdminSettingsService } from './settings.service';

/**
 * Commission, GST, TCS / TDS and same-day delivery settings. Every route needs settings.manage. A rule that has
 * started cannot be edited or deleted: end it and add a new one.
 */
@ApiTags('Admin / Settings')
@Controller('settings')
@AdminAccess(ADMIN_PERMISSION.SETTINGS_MANAGE)
export class AdminSettingsController {
  constructor(private readonly settings: AdminSettingsService) {}

  // ------------------------------------------------------- commission rules

  /** ?scope &sellerId &brandId &categoryId &state &page &limit — `data.rules`. */
  @ApiOperation({ summary: 'List commission rules' })
  @ApiResult(CommissionRuleResource, { page: 'rules' })
  @Get('commission-rules')
  @SuccessMessage('COMMISSION_RULES_LOADED')
  async commissionRules(@Query() query: CommissionRuleQueryDto) {
    const { data, meta } = await this.settings.listCommissionRules(query);
    return ResponseBuilder.asSuccess()
      .withPagination(CommissionRuleResource.collection(data), meta, 'rules')
      .build();
  }

  /** ?sellingPrice &sellerId &brandId &categoryId &at — the rule a sale would use. */
  @ApiOperation({ summary: 'Preview commission' })
  @ApiResult(CommissionPreviewResource)
  @Get('commission-rules/preview')
  @SuccessMessage('COMMISSION_PREVIEW_LOADED')
  async previewCommission(@Query() query: CommissionPreviewQueryDto) {
    const data = await this.settings.previewCommission(query);
    return ResponseBuilder.success(CommissionPreviewResource.transform(data));
  }

  @ApiOperation({ summary: 'Create a commission rule' })
  @ApiResult(CommissionRuleResource)
  @Post('commission-rules')
  @SuccessMessage('COMMISSION_RULE_CREATED')
  async createCommissionRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCommissionRuleDto,
  ) {
    const row = await this.settings.createCommissionRule(
      adminContext(admin),
      dto,
    );
    return ResponseBuilder.success(CommissionRuleResource.transform(row));
  }

  @ApiOperation({ summary: 'Update a commission rule' })
  @ApiResult(CommissionRuleResource)
  @Patch('commission-rules/:id')
  @SuccessMessage('COMMISSION_RULE_UPDATED')
  async updateCommissionRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCommissionRuleDto,
  ) {
    const row = await this.settings.updateCommissionRule(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(CommissionRuleResource.transform(row));
  }

  /** { effectiveTo? } — default now. */
  @ApiOperation({ summary: 'End a commission rule' })
  @ApiResult(CommissionRuleResource)
  @Post('commission-rules/:id/end')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('COMMISSION_RULE_ENDED')
  async endCommissionRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: EndRuleDto,
  ) {
    const row = await this.settings.endCommissionRule(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(CommissionRuleResource.transform(row));
  }

  @ApiOperation({ summary: 'Delete a commission rule' })
  @ApiResult(IdResource)
  @Delete('commission-rules/:id')
  @SuccessMessage('COMMISSION_RULE_DELETED')
  async deleteCommissionRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.settings.deleteCommissionRule(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(data);
  }

  // --------------------------------------------------------------- GST rules

  /** ?hsnPrefix &page &limit — `data.rules`. */
  @ApiOperation({ summary: 'List tax rules' })
  @ApiResult(TaxRuleResource, { page: 'rules' })
  @Get('tax-rules')
  @SuccessMessage('TAX_RULES_LOADED')
  async taxRules(@Query() query: TaxRuleQueryDto) {
    const { data, meta } = await this.settings.listTaxRules(query);
    return ResponseBuilder.asSuccess()
      .withPagination(TaxRuleResource.collection(data), meta, 'rules')
      .build();
  }

  /** ?hsnCode &unitPrice &on — the GST rate that applies. */
  @ApiOperation({ summary: 'Preview tax' })
  @ApiResult(TaxPreviewResource)
  @Get('tax-rules/preview')
  @SuccessMessage('TAX_PREVIEW_LOADED')
  async previewTax(@Query() query: TaxPreviewQueryDto) {
    const data = await this.settings.previewTax(query);
    return ResponseBuilder.success(TaxPreviewResource.transform(data));
  }

  @ApiOperation({ summary: 'Create a tax rule' })
  @ApiResult(TaxRuleResource)
  @Post('tax-rules')
  @SuccessMessage('TAX_RULE_CREATED')
  async createTaxRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateTaxRuleDto,
  ) {
    const row = await this.settings.createTaxRule(adminContext(admin), dto);
    return ResponseBuilder.success(TaxRuleResource.transform(row));
  }

  /** { effectiveTo? } — the last day it applies, default today. */
  @ApiOperation({ summary: 'End a tax rule' })
  @ApiResult(TaxRuleResource)
  @Post('tax-rules/:id/end')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('TAX_RULE_ENDED')
  async endTaxRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: EndRuleDto,
  ) {
    const row = await this.settings.endTaxRule(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(TaxRuleResource.transform(row));
  }

  @ApiOperation({ summary: 'Delete a tax rule' })
  @ApiResult(IdResource)
  @Delete('tax-rules/:id')
  @SuccessMessage('TAX_RULE_DELETED')
  async deleteTaxRule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.settings.deleteTaxRule(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(data);
  }

  // --------------------------------------------------------- TCS / TDS rates

  /** ?code — `data.rates`, newest first per code. */
  @ApiOperation({ summary: 'List statutory rates' })
  @ApiResult(StatutoryRateResource, { list: true, key: 'rates' })
  @Get('statutory-rates')
  @SuccessMessage('STATUTORY_RATES_LOADED')
  async statutoryRates(@Query() query: StatutoryRateQueryDto) {
    const rows = await this.settings.listStatutoryRates(query);
    return ResponseBuilder.success({
      rates: StatutoryRateResource.collection(rows),
    });
  }

  /** { code, ratePercent, effectiveFrom, note? } */
  @ApiOperation({ summary: 'Create a statutory rate' })
  @ApiResult(StatutoryRateResource)
  @Post('statutory-rates')
  @SuccessMessage('STATUTORY_RATE_CREATED')
  async createStatutoryRate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateStatutoryRateDto,
  ) {
    const row = await this.settings.createStatutoryRate(
      adminContext(admin),
      dto,
    );
    return ResponseBuilder.success(StatutoryRateResource.transform(row));
  }

  @ApiOperation({ summary: 'Delete a statutory rate' })
  @ApiResult(IdResource)
  @Delete('statutory-rates/:id')
  @SuccessMessage('STATUTORY_RATE_DELETED')
  async deleteStatutoryRate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.settings.deleteStatutoryRate(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(data);
  }

  // ------------------------------------------------------ same-day delivery

  @ApiOperation({ summary: 'Get the same-day delivery switch' })
  @ApiResult(SameDayDeliveryResource)
  @Get('same-day-delivery')
  @SuccessMessage('SAME_DAY_SWITCH_LOADED')
  async sameDayDelivery() {
    return ResponseBuilder.success(
      SameDayDeliveryResource.transform(await this.settings.sameDayDelivery()),
    );
  }

  /**
   * { isEnabled } — live at once. Off hides same-day (quick) delivery from the seller panel, the
   * website and the app and refuses new same-day orders; orders already placed go on.
   */
  @ApiOperation({ summary: 'Switch same-day delivery on or off' })
  @ApiResult(SameDayDeliveryResource)
  @Put('same-day-delivery')
  async switchSameDayDelivery(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: SameDayDeliveryDto,
  ) {
    const data = await this.settings.switchSameDayDelivery(
      adminContext(admin),
      dto.isEnabled,
    );
    return ResponseBuilder.success(
      SameDayDeliveryResource.transform(data),
      successText(
        data.isEnabled ? 'SAME_DAY_SWITCHED_ON' : 'SAME_DAY_SWITCHED_OFF',
      ),
    );
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminSettingsController],
  providers: [AdminSettingsService],
})
export class AdminSettingsModule {}
