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
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CheckoutModule } from '@/modules/checkout/checkout.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import {
  CheckoutRulePreviewResource,
  CheckoutRuleResource,
} from './checkout-rules.resource';
import { CheckoutRulesService } from './checkout-rules.service';
import {
  CheckoutRulePreviewDto,
  CheckoutRuleQueryDto,
  CreateCheckoutRuleDto,
  EndCheckoutRuleDto,
  UpdateCheckoutRuleDto,
} from './dto';

/**
 * Delivery and COD fees, tax choices and payment methods of checkout. Reading needs
 * checkout.read, changing checkout.manage. While no rule is running, nothing can be ordered.
 */
@ApiTags('Admin / Checkout rules')
@Controller('settings/checkout-rules')
export class AdminCheckoutRulesController {
  constructor(private readonly rules: CheckoutRulesService) {}

  /** ?state &page &limit — `data.rules`, newest first. */
  @ApiOperation({ summary: 'List checkout rules' })
  @ApiResult(CheckoutRuleResource, { page: 'rules' })
  @ApiErrors('VALIDATION_FAILED')
  @AdminAccess(ADMIN_PERMISSION.CHECKOUT_READ)
  @Get()
  @SuccessMessage('CHECKOUT_RULES_LOADED')
  async list(@Query() query: CheckoutRuleQueryDto) {
    const { data, meta } = await this.rules.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(CheckoutRuleResource.collection(data), meta, 'rules')
      .build();
  }

  /** What a rule charges for a made-up order. Nothing is saved. */
  @ApiOperation({ summary: 'Preview the charges of a checkout rule' })
  @ApiResult(CheckoutRulePreviewResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'CHECKOUT_INPUT_INVALID',
    'CHECKOUT_RULE_NOT_FOUND',
  )
  @AdminAccess(ADMIN_PERMISSION.CHECKOUT_READ)
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CHECKOUT_RULE_PREVIEW_LOADED')
  async preview(@Body() dto: CheckoutRulePreviewDto) {
    const data = await this.rules.preview(dto);
    return ResponseBuilder.success(CheckoutRulePreviewResource.transform(data));
  }

  /** Two rules cannot cover the same moment: end the running one first, or start when it ends. */
  @ApiOperation({ summary: 'Create a checkout rule' })
  @ApiResult(CheckoutRuleResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'PRICE_RANGE_INVALID',
    'DATE_RANGE_INVALID',
    'CHECKOUT_RULE_OVERLAP',
  )
  @AdminAccess(ADMIN_PERMISSION.CHECKOUT_MANAGE)
  @Post()
  @SuccessMessage('CHECKOUT_RULE_CREATED')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCheckoutRuleDto,
  ) {
    const row = await this.rules.create(adminContext(admin), dto);
    return ResponseBuilder.success(CheckoutRuleResource.transform(row));
  }

  /** Only before it starts. */
  @ApiOperation({ summary: 'Update a checkout rule' })
  @ApiResult(CheckoutRuleResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'PRICE_RANGE_INVALID',
    'DATE_RANGE_INVALID',
    'CHECKOUT_RULE_NOT_FOUND',
    'RULE_ALREADY_STARTED',
    'CHECKOUT_RULE_OVERLAP',
  )
  @AdminAccess(ADMIN_PERMISSION.CHECKOUT_MANAGE)
  @Patch(':id')
  @SuccessMessage('CHECKOUT_RULE_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCheckoutRuleDto,
  ) {
    const row = await this.rules.update(adminContext(admin), parseId(id), dto);
    return ResponseBuilder.success(CheckoutRuleResource.transform(row));
  }

  /** { effectiveTo? } — default now. */
  @ApiOperation({ summary: 'End a checkout rule' })
  @ApiResult(CheckoutRuleResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'DATE_RANGE_INVALID',
    'CHECKOUT_RULE_NOT_FOUND',
    'RULE_ALREADY_ENDED',
    'CHECKOUT_RULE_OVERLAP',
  )
  @AdminAccess(ADMIN_PERMISSION.CHECKOUT_MANAGE)
  @Post(':id/end')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CHECKOUT_RULE_ENDED')
  async end(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: EndCheckoutRuleDto,
  ) {
    const row = await this.rules.end(adminContext(admin), parseId(id), dto);
    return ResponseBuilder.success(CheckoutRuleResource.transform(row));
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule, CheckoutModule],
  controllers: [AdminCheckoutRulesController],
  providers: [CheckoutRulesService],
})
export class AdminCheckoutRulesModule {}
