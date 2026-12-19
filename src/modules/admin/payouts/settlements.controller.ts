import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { DemoSettlementsService } from '@/modules/settlements/settlements.service';
import {
  DemoSettlementsResource,
  DemoRuleDto,
  DemoRuleArchiveDto,
  DemoSettlementActionDto,
} from '@/modules/settlements/settlements.resource';

@ApiTags('Admin / Payouts')
@Controller('settlement-demo')
@AdminAccess(ADMIN_PERMISSION.PAYOUT_RELEASE)
export class DemoSettlementsController {
  constructor(private readonly service: DemoSettlementsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Demo seller accounts and settlement rules' })
  @ApiResult(DemoSettlementsResource)
  @SuccessMessage('PAYOUTS_LOADED')
  async overview() {
    return ResponseBuilder.success(await this.service.dashboard());
  }

  @ApiOperation({ summary: 'Create, edit or activate a demo settlement rule' })
  @ApiResult(DemoSettlementsResource)
  @Post('rules')
  @HttpCode(200)
  @SuccessMessage('DEMO_RULE_SAVED')
  async save(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: DemoRuleDto,
  ) {
    return ResponseBuilder.success(
      await this.service.rule(adminContext(admin), dto),
    );
  }

  @ApiOperation({ summary: 'Archive an inactive demo rule' })
  @ApiResult(DemoSettlementsResource)
  @Post('rules/archive')
  @HttpCode(200)
  @SuccessMessage('DEMO_RULE_SAVED')
  async archive(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: DemoRuleArchiveDto,
  ) {
    return ResponseBuilder.success(
      await this.service.rule(adminContext(admin), dto),
    );
  }

  @ApiOperation({
    summary: 'Simulate hold release, payout or return for one seller',
  })
  @ApiResult(DemoSettlementsResource)
  @Post('accounts/:sellerId')
  @HttpCode(200)
  @SuccessMessage('DEMO_SETTLEMENT_UPDATED')
  async change(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('sellerId') id: string,
    @Body() dto: DemoSettlementActionDto,
  ) {
    return ResponseBuilder.success(
      await this.service.change(
        adminContext(admin),
        parseId(id, 'sellerId'),
        dto,
      ),
    );
  }
}
