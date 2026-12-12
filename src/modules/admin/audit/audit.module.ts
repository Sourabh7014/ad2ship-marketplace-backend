import { Controller, Get, Module, Query } from '@nestjs/common';
import { SuccessMessage } from '@/common/messages/app-error';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess } from '../admin-access';
import { AdminAuditService } from './admin-audit.service';
import { AuditLogQueryDto } from './audit.dto';
import { AuditLogResource } from './audit.resource';

/** Who changed what in the admin panel. */
@Controller('audit-logs')
@AdminAccess(ADMIN_PERMISSION.ADMIN_MANAGE)
export class AdminAuditController {
  constructor(private readonly audit: AdminAuditService) {}

  /** ?adminId &entityType &entityId &action &page &limit — `data.logs`, newest first. */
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
