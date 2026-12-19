import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess } from '../admin-access';
import { AdminAuditService } from './admin-audit.service';
import { AuditLogQueryDto } from './audit.dto';
import { AuditLogResource } from './audit.resource';

/** Who changed what in the admin panel. */
@ApiTags('Admin / Audit')
@Controller('audit-logs')
@AdminAccess(ADMIN_PERMISSION.ADMIN_MANAGE)
export class AdminAuditController {
  constructor(private readonly audit: AdminAuditService) {}

  /** ?adminId &entityType &entityId &action &page &limit — `data.logs`, newest first. */
  @ApiOperation({ summary: 'List admin audit events' })
  @ApiResult(AuditLogResource, { page: 'logs' })
  @Get()
  @SuccessMessage('AUDIT_LOGS_LOADED')
  async list(@Query() query: AuditLogQueryDto) {
    const { data, meta } = await this.audit.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AuditLogResource.collection(data), meta, 'logs')
      .build();
  }
}

/** Import this module to write audit rows (AdminAuditService.record). */
@Module({
  imports: [AdminAuthModule],
  controllers: [AdminAuditController],
  providers: [AdminAuditService],
  exports: [AdminAuditService],
})
export class AdminAuditModule {}
