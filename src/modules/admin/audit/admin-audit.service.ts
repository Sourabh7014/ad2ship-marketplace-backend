import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { paginate } from '@/common/utils/paginate';
import type { AdminContext } from '../admin-access';
import { AuditLogQueryDto } from './audit.dto';

export interface AuditEntry {
  /** CATEGORY_CREATED, CUSTOMER_BLOCKED, PAYOUT_PAID … */
  action: string;
  /** category, brand, user, admin, admin_role, payout … */
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  /** The values written. Dates and Decimals are stored as JSON strings. */
  changes?: Record<string, unknown> | null;
}

type Db = Prisma.TransactionClient | PrismaService;

export const auditInclude = {
  admin: { select: { id: true, name: true, email: true } },
} satisfies Prisma.AdminAuditLogInclude;

export type AuditRow = Prisma.AdminAuditLogGetPayload<{
  include: typeof auditInclude;
}>;

/**
 * The admin activity log (admin_audit_logs, append-only). Pass the transaction client so the
 * log row is written together with the change it describes.
 */
@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(admin: AdminContext, entry: AuditEntry, db: Db = this.prisma) {
    await db.adminAuditLog.create({
      data: {
        adminId: admin.userId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        reason: entry.reason?.trim() || null,
        changes: entry.changes
          ? (JSON.parse(JSON.stringify(entry.changes)) as Prisma.InputJsonValue)
          : undefined,
      },
    });
  }

  /** Newest first. */
  list(query: AuditLogQueryDto) {
    return paginate<AuditRow>(
      this.prisma.adminAuditLog,
      {
        where: {
          adminId: query.adminId,
          entityType: query.entityType,
          entityId: query.entityId,
          action: query.action,
        },
        include: auditInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** The latest entries about one record, e.g. why a customer was blocked. */
  forEntity(entityType: string, entityId: string, take = 20) {
    return this.prisma.adminAuditLog.findMany({
      where: { entityType, entityId },
      include: auditInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }
}
