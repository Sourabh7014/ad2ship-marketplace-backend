import { Injectable } from '@nestjs/common';
import {
  CatalogStatus,
  DeliveryType,
  HomePlatform,
  MediaType,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { AppError, FieldError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { isPublicNow } from '@/modules/checkout/coupon-offer';
import { ALL_TAB } from '@/modules/homepage/content-rules';
import { HomeLinkService } from '@/modules/homepage/home-link.service';
import { productImageUrl } from '@/modules/user/shopping/shop-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  OptionType,
  OptionsQueryDto,
  SaveDeliverySettingsDto,
  SaveTabsDto,
} from './dto';
import { refuse } from './home-refs.service';
import { adminMediaUrl } from './homepages.service';

const TAB_DETAIL = {
  categories: {
    select: { category: { select: { id: true, name: true, path: true } } },
  },
} satisfies Prisma.HomeTabInclude;

/** One choice of a picker in the admin panel. */
export interface HomeOption {
  id: string;
  label: string;
  sublabel: string | null;
  imageUrl: string | null;
}

/**
 * Settings both homepages share, and the search behind the pickers. Saving tabs or delivery
 * settings counts at once: they are not part of a draft.
 */
@Injectable()
export class HomeSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly links: HomeLinkService,
  ) {}

  // -------------------------------------------------------------------- tabs

  /** Every tab, also those that are off, in order. */
  tabs() {
    return this.prisma.homeTab.findMany({
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      include: TAB_DETAIL,
    });
  }

  /** The whole list, in display order. Tabs are known by their key; missing ones are deleted. */
  async saveTabs(admin: AdminContext, dto: SaveTabsDto) {
    const tree = await this.links.categories();
    const tabs = dto.tabs.map((t) => ({
      key: t.key.toUpperCase(),
      label: t.label,
      genders: t.genders ?? [],
      categoryIds: t.categoryIds ?? [],
      isActive: t.isActive ?? true,
    }));
    const problems: FieldError[] = [];
    tabs.forEach((tab, i) => {
      const add = (field: string, message: string) =>
        problems.push({ field: `tabs.${i}.${field}`, message });
      if (!/^[A-Z][A-Z0-9_]*$/.test(tab.key))
        add('key', 'Use capital letters, digits and underscores, e.g. WOMEN.');
      if (tabs.findIndex((t) => t.key === tab.key) !== i)
        add('key', `The key ${tab.key} is used twice.`);
      const filtered = tab.genders.length > 0 || tab.categoryIds.length > 0;
      if (tab.key === ALL_TAB && (filtered || !tab.isActive))
        add('key', 'The ALL tab shows everything and is always on.');
      if (tab.key !== ALL_TAB && tab.isActive && !filtered)
        add('genders', `Choose genders or a category for ${tab.label}.`);
      if (tab.categoryIds.some((id) => !tree.get(id)))
        add('categoryIds', 'Choose a category that is on.');
    });
    if (!tabs.some((t) => t.key === ALL_TAB))
      problems.push({
        field: 'tabs',
        message: 'The ALL tab cannot be removed.',
      });
    refuse(problems);

    const removed = await this.prisma.homeTab.findMany({
      where: { key: { notIn: tabs.map((t) => t.key) } },
      include: { _count: { select: { sections: true } } },
    });
    const used = removed.find((t) => t._count.sections > 0);
    if (used)
      throw new AppError('HOME_TAB_IN_USE', { params: { tab: used.label } });

    await this.prisma.$transaction(async (tx) => {
      await tx.homeTab.deleteMany({
        where: { id: { in: removed.map((t) => t.id) } },
      });
      for (const [sortOrder, { categoryIds, ...tab }] of tabs.entries()) {
        const row = await tx.homeTab.upsert({
          where: { key: tab.key },
          update: { ...tab, sortOrder },
          create: { ...tab, sortOrder },
        });
        await tx.homeTabCategory.deleteMany({ where: { tabId: row.id } });
        if (categoryIds.length)
          await tx.homeTabCategory.createMany({
            data: categoryIds.map((categoryId) => ({
              tabId: row.id,
              categoryId,
            })),
          });
      }
      await this.audit.record(
        admin,
        {
          action: 'HOME_TABS_SAVED',
          entityType: 'home_tabs',
          changes: { tabs, removed: removed.map((t) => t.key) },
        },
        tx,
      );
    });
    return this.tabs();
  }

  // ---------------------------------------------------------------- delivery

  /** One entry per delivery type, with nulls where nothing is set yet. */
  async deliverySettings() {
    const rows = await this.prisma.deliverySetting.findMany();
    return Object.values(DeliveryType).map(
      (deliveryType) =>
        rows.find((r) => r.deliveryType === deliveryType) ?? {
          deliveryType,
          minOrderValue: null,
          freeDeliveryAbove: null,
          message: null,
          updatedAt: null,
        },
    );
  }

  async saveDeliverySettings(
    admin: AdminContext,
    dto: SaveDeliverySettingsDto,
  ) {
    const types = dto.settings.map((s) => s.deliveryType);
    if (new Set(types).size !== types.length)
      refuse([
        { field: 'settings', message: 'Send each delivery type only once.' },
      ]);
    await this.prisma.$transaction(async (tx) => {
      for (const { deliveryType, ...s } of dto.settings) {
        const data = {
          minOrderValue: s.minOrderValue ?? null,
          freeDeliveryAbove: s.freeDeliveryAbove ?? null,
          message: s.message || null,
        };
        await tx.deliverySetting.upsert({
          where: { deliveryType },
          update: data,
          create: { deliveryType, ...data },
        });
      }
      await this.audit.record(
        admin,
        {
          action: 'DELIVERY_SETTINGS_SAVED',
          entityType: 'delivery_settings',
          changes: { settings: dto.settings },
        },
        tx,
      );
    });
    return this.deliverySettings();
  }

  // ----------------------------------------------------------------- pickers

  /**
   * Things an admin can choose on a homepage, by name. Only a name and a picture, so content
   * managers need no access to sellers' KYC or the taxonomy.
   */
  async options(
    type: OptionType,
    query: OptionsQueryDto,
  ): Promise<HomeOption[]> {
    const { q } = query;
    const take = query.limit ?? 20;
    const named = q
      ? ({ contains: q, mode: 'insensitive' } as const)
      : undefined;
    const option = (
      id: string,
      label: string,
      sublabel: string | null = null,
      imageUrl: string | null = null,
    ): HomeOption => ({ id, label, sublabel, imageUrl });
    const { prisma } = this;

    switch (type) {
      case 'PRODUCT': {
        const rows = await prisma.catalogProduct.findMany({
          where: {
            deletedAt: null,
            catalogStatus: CatalogStatus.ACTIVE,
            ...(named
              ? { OR: [{ title: named }, { brand: { name: named } }] }
              : {}),
          },
          orderBy: [{ firstPublishedAt: 'desc' }, { id: 'desc' }],
          take,
          select: {
            id: true,
            title: true,
            baseColour: true,
            brand: { select: { name: true } },
            media: {
              where: { mediaType: MediaType.IMAGE },
              orderBy: { sortOrder: 'asc' },
              take: 1,
              select: { id: true },
            },
          },
        });
        return rows.map((p) =>
          option(
            p.id,
            p.title,
            `${p.brand.name} · ${p.baseColour}`,
            p.media[0] ? productImageUrl(p.id, p.media[0].id) : null,
          ),
        );
      }
      case 'CATEGORY': {
        const term = q?.toLowerCase() ?? '';
        return (await this.links.categories())
          .all()
          .filter((c) => c.trail.toLowerCase().includes(term))
          .slice(0, take)
          .map((c) => option(c.id, c.name, c.trail));
      }
      case 'BRAND': {
        const rows = await prisma.brand.findMany({
          where: { isActive: true, name: named },
          orderBy: { name: 'asc' },
          take,
          select: { id: true, name: true },
        });
        return rows.map((b) => option(b.id, b.name));
      }
      case 'SELLER': {
        const rows = await prisma.seller.findMany({
          where: {
            deletedAt: null,
            accountStatus: SellerAccountStatus.ACTIVE,
            onboardingStatus: SellerOnboardingStatus.APPROVED,
            displayName: named,
          },
          orderBy: { displayName: 'asc' },
          take,
          select: { id: true, displayName: true },
        });
        return rows.map((s) => option(s.id, s.displayName));
      }
      case 'COLLECTION': {
        const rows = await prisma.collection.findMany({
          where: { title: named },
          orderBy: { updatedAt: 'desc' },
          take,
        });
        return rows.map((c) =>
          option(
            c.id,
            c.title,
            c.isActive ? c.slug : `${c.slug} · off`,
            c.imageId && adminMediaUrl(c.imageId),
          ),
        );
      }
      case 'CAMPAIGN': {
        const rows = await prisma.campaign.findMany({
          where: { name: named },
          orderBy: { startsAt: 'desc' },
          take,
        });
        return rows.map((c) =>
          option(
            c.id,
            c.name,
            `${c.startsAt.toISOString()} – ${c.endsAt.toISOString()}`,
          ),
        );
      }
      case 'COUPON': {
        // Public and running ones only, so content managers see no private codes.
        const { OR: dates, ...running } = isPublicNow(new Date());
        const rows = await prisma.coupon.findMany({
          where: {
            ...running,
            AND: [
              { OR: dates },
              ...(named ? [{ OR: [{ code: named }, { title: named }] }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
          take,
          select: { id: true, code: true, title: true },
        });
        return rows.map((c) => option(c.id, c.code, c.title));
      }
      case 'BANNER': {
        const rows = await prisma.banner.findMany({
          where: { platform: query.platform, name: named },
          orderBy: { updatedAt: 'desc' },
          take,
        });
        return rows.map((b) =>
          option(
            b.id,
            b.name,
            `${b.platform === HomePlatform.APP ? 'App' : 'Website'}${b.isActive ? '' : ' · off'}`,
            adminMediaUrl(b.imageId),
          ),
        );
      }
    }
  }
}
