import { Injectable } from '@nestjs/common';
import { AppError } from '@/common/messages/app-error';
import { newId } from '@/common/utils/ids';
import { PrismaService } from '@/database/prisma.service';
import type { AdminContext } from '@/modules/admin/admin-access';
import { AdminAuditService } from '@/modules/admin/audit/admin-audit.service';
import { inTransaction } from '@/modules/orders/transactions';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { demoAccount, demoRules } from './account';
import { lockDemoSeller, reverseDemoReturn } from './demo-ledger';
import { localDemoEnabled } from './local-demo';
import {
  DemoRuleArchiveDto,
  DemoRuleDto,
  DemoSettlementActionDto,
  DemoSettlementsResource,
} from './settlements.resource';

function assertDemo() {
  if (!localDemoEnabled()) throw new AppError('FORBIDDEN');
}

@Injectable()
export class DemoSettlementsService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async dashboard(): Promise<DemoSettlementsResource> {
    if (!localDemoEnabled())
      return { enabled: false, revision: '', rules: [], accounts: [] };
    const ids = await this.db.demoSettlementEntry.findMany({
      distinct: ['sellerId'],
      select: { sellerId: true },
    });
    const accounts = await Promise.all(
      ids.map(({ sellerId }) => demoAccount(this.db, sellerId)),
    );
    return {
      enabled: true,
      ...(await demoRules(this.db)),
      accounts: accounts.sort((a, b) =>
        a.sellerName.localeCompare(b.sellerName),
      ),
    };
  }

  async rule(admin: AdminContext, dto: DemoRuleDto | DemoRuleArchiveDto) {
    assertDemo();
    await inTransaction(this.db, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('demo-settlement-rules'))`;
      const { revision, rules } = await demoRules(tx);
      const existing = rules.find((r) => r.id === dto.id);
      if (dto.revision !== revision || (dto.id && !existing))
        throw new AppError('DEMO_SETTLEMENT_CHANGED');
      if (!('name' in dto)) {
        if (!existing || existing.active)
          throw new AppError('DEMO_RULE_REQUIRED');
        await tx.demoSettlementPolicy.update({
          where: { id: dto.id },
          data: { archived: true },
        });
        await this.audit.record(
          admin,
          {
            action: 'DEMO_RULE_ARCHIVED',
            entityType: 'demo_rule',
            changes: { id: dto.id, name: existing.name },
          },
          tx,
        );
        return;
      }
      const sellerId = dto.sellerId ?? null;
      if (existing && existing.sellerId !== sellerId)
        throw new AppError('DEMO_SETTLEMENT_CHANGED');
      if (existing?.active && !sellerId && !dto.active)
        throw new AppError('DEMO_RULE_REQUIRED');
      if (
        sellerId &&
        !(await tx.seller.findFirst({
          where: { id: sellerId, deletedAt: null },
          select: { id: true },
        }))
      )
        throw new AppError('SELLER_NOT_FOUND');
      if (dto.active)
        await tx.demoSettlementPolicy.updateMany({
          where: { sellerId, active: true },
          data: { active: false },
        });
      const data = {
        sellerId,
        name: dto.name.trim(),
        commissionPercent: dto.commissionPercent,
        fixedFee: dto.fixedFee,
        feeTaxPercent: dto.feeTaxPercent,
        holdDays: dto.holdDays,
        active: dto.active,
      };
      const rule = existing
        ? await tx.demoSettlementPolicy.update({
            where: { id: existing.id },
            data,
          })
        : await tx.demoSettlementPolicy.create({ data });
      await this.audit.record(
        admin,
        {
          action: 'DEMO_RULE_SAVED',
          entityType: 'demo_rule',
          changes: { ...data, id: rule.id },
        },
        tx,
      );
    });
    return this.dashboard();
  }

  async change(
    admin: AdminContext,
    sellerId: string,
    dto: DemoSettlementActionDto,
  ) {
    assertDemo();
    await inTransaction(this.db, async (tx) => {
      await lockDemoSeller(tx, sellerId);
      if (
        !(await tx.demoSettlementEntry.findFirst({
          where: { sellerId },
          select: { id: true },
        }))
      )
        throw new AppError('SELLER_NOT_FOUND');
      const account = await demoAccount(tx, sellerId);
      if (dto.revision !== account.revision)
        throw new AppError('DEMO_SETTLEMENT_CHANGED');
      const reason = dto.reason?.trim();
      if (dto.action === 'PAYOUT') {
        if (!account.bankReady) throw new AppError('PAYOUT_BANK_NOT_READY');
        if (account.available <= 0) throw new AppError('PAYOUT_NOTHING_DUE');
        const id = newId();
        await tx.demoSettlementEntry.create({
          data: {
            id,
            key: 'payout:' + dto.revision,
            kind: 'PAYOUT',
            amount: BigInt(toPaise(account.available)),
            sellerId,
            note: 'Simulated payout · DEMO-' + id.slice(-12).toUpperCase(),
          },
        });
      } else if (dto.action === 'RELEASE') {
        if (!account.entries.some((e) => e.pending))
          throw new AppError('DEMO_SETTLEMENT_CHANGED');
        const held = account.entries.filter((e) => e.pending && e.itemId);
        await tx.demoSettlementEntry.createMany({
          data: held.map((e) => ({
            key: 'release:' + e.itemId,
            kind: 'RELEASE',
            sellerId,
            orderItemId: e.itemId,
            amount: 0n,
            note: reason ?? 'Hold released early by admin',
          })),
        });
      } else if (dto.action === 'RETURN') {
        if (!dto.itemId || !dto.units || !reason)
          throw new AppError('DEMO_RETURN_DETAILS');
        await reverseDemoReturn(tx, dto.itemId, dto.units, newId(), {
          sellerId,
          reason,
        });
      } else throw new AppError('STATUS_CHANGED');
      await this.audit.record(
        admin,
        {
          action: 'DEMO_SETTLEMENT_' + dto.action,
          entityType: 'seller',
          entityId: sellerId,
          reason,
          changes: {
            itemId: dto.itemId,
            units: dto.units,
            availableBefore: account.available,
            pendingBefore: account.pending,
            revision: dto.revision,
          },
        },
        tx,
      );
    });
    return this.dashboard();
  }
}
