import { Injectable } from '@nestjs/common';
import {
  CatalogStatus,
  CollectionType,
  HomeActionType,
  HomePlatform,
  HomeVersionStatus,
  MediaType,
  Prisma,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AppError, FieldError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import {
  ActionInput,
  actionColumns,
  cleanFilters,
} from '@/modules/homepage/actions';
import { BANNER_THEMES } from '@/modules/homepage/section-rules';
import { slugify } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  BannerListQueryDto,
  CampaignListQueryDto,
  CollectionListQueryDto,
  CollectionRuleDto,
  CreateBannerDto,
  CreateCampaignDto,
  CreateCollectionDto,
  UpdateBannerDto,
  UpdateCampaignDto,
  UpdateCollectionDto,
} from './dto';
import {
  HomeRefsService,
  isDuplicate,
  isReferenced,
  refuse,
} from './home-refs.service';
import { HomeUsageService, UsageKind } from './home-usage.service';
import { sentValues } from './sent-values';

const BANNER_INCLUDE = {
  image: true,
  mobileImage: true,
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.BannerInclude;

const COLLECTION_INCLUDE = {
  image: true,
  _count: { select: { items: true } },
} satisfies Prisma.CollectionInclude;

const COLLECTION_DETAIL = {
  ...COLLECTION_INCLUDE,
  items: {
    orderBy: { sortOrder: 'asc' },
    select: {
      product: {
        select: {
          id: true,
          title: true,
          catalogStatus: true,
          deletedAt: true,
          brand: { select: { name: true } },
          media: {
            where: { mediaType: MediaType.IMAGE },
            orderBy: { sortOrder: 'asc' },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
} satisfies Prisma.CollectionInclude;

const CAMPAIGN_INCLUDE = {
  collection: { select: { id: true, title: true, isActive: true } },
} satisfies Prisma.CampaignInclude;

type BannerRow = Prisma.BannerGetPayload<{ include: typeof BANNER_INCLUDE }>;
type CollectionRow = Prisma.CollectionGetPayload<{
  include: typeof COLLECTION_INCLUDE;
}>;
type CampaignRow = Prisma.CampaignGetPayload<{
  include: typeof CAMPAIGN_INCLUDE;
}>;

export type SpanStatus = 'ACTIVE' | 'INACTIVE' | 'SCHEDULED' | 'EXPIRED';

/** On or off, and where `now` is between its dates. */
export function spanStatus(
  row: { isActive: boolean; startsAt: Date | null; endsAt: Date | null },
  now: Date,
): SpanStatus {
  if (!row.isActive) return 'INACTIVE';
  if (row.endsAt && row.endsAt <= now) return 'EXPIRED';
  return row.startsAt && row.startsAt > now ? 'SCHEDULED' : 'ACTIVE';
}

/** The same as a filter, for banners (open ends) and campaigns (both dates set). */
function spanWhere(status: SpanStatus | undefined, now: Date) {
  const started = { OR: [{ startsAt: null }, { startsAt: { lte: now } }] };
  const notOver = { OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
  switch (status) {
    case 'ACTIVE':
      return { isActive: true, AND: [started, notOver] };
    case 'SCHEDULED':
      return { isActive: true, startsAt: { gt: now }, AND: [notOver] };
    case 'EXPIRED':
      return { isActive: true, endsAt: { lte: now } };
    case 'INACTIVE':
      return { isActive: false };
    default:
      return {};
  }
}

const SLUG_MAX = 140;

/**
 * Banners, collections and campaigns, which homepages point at. What an edit does to a live page:
 * - banner: its picture and words are locked while a live or scheduled homepage shows it; only
 *   turning it on or off is allowed, and counts at once;
 * - collection and campaign: every change counts at once, on the app and the website.
 * Admins see `usedBy` first. Nothing that a version (also an old one) points at can be deleted.
 */
@Injectable()
export class HomeLibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly refs: HomeRefsService,
    private readonly usage: HomeUsageService,
  ) {}

  // ----------------------------------------------------------------- banners

  async listBanners(query: BannerListQueryDto) {
    const now = new Date();
    const { data, meta } = await paginate<BannerRow>(
      this.prisma.banner,
      {
        where: {
          platform: query.platform,
          ...spanWhere(query.status, now),
          ...(query.q
            ? {
                OR: [
                  { name: { contains: query.q, mode: 'insensitive' } },
                  { title: { contains: query.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: BANNER_INCLUDE,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { data: await this.withLive('banner', data, now), meta };
  }

  async banner(id: string) {
    const row = await this.prisma.banner.findUnique({
      where: { id },
      include: BANNER_INCLUDE,
    });
    if (!row) throw new AppError('BANNER_NOT_FOUND');
    return this.withUsage('banner', row);
  }

  async createBanner(admin: AdminContext, dto: CreateBannerDto) {
    const { action, ...fields } = dto;
    this.checkBanner(dto.platform, dto);
    const link = (action as ActionInput | undefined) ?? null;
    await this.refs.check({ ...fields, action: link }, dto.platform);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.banner.create({
        data: {
          ...(sentValues(fields) as typeof fields),
          ...actionColumns(link),
        },
      });
      await this.record(tx, admin, 'BANNER_CREATED', 'banner', created.id, dto);
      return created;
    });
    return this.banner(row.id);
  }

  async updateBanner(admin: AdminContext, id: string, dto: UpdateBannerDto) {
    const banner = await this.prisma.banner.findUnique({ where: { id } });
    if (!banner) throw new AppError('BANNER_NOT_FOUND');
    const { action, ...fields } = dto;
    const sent = sentValues(fields);
    const edits = Object.keys(sentValues(dto)).filter((k) => k !== 'isActive');
    if (edits.length) {
      const usedBy = (await this.usage.of('banner', [id])).get(id) ?? [];
      const shown = usedBy.filter((u) => u.state !== 'DRAFT');
      if (shown.length)
        throw new AppError('BANNER_IN_USE', { details: { usedBy: shown } });
    }
    this.checkBanner(banner.platform, { ...banner, ...sent });
    const link = action as ActionInput | null | undefined;
    await this.refs.check({ ...fields, action: link }, banner.platform);
    await this.prisma.$transaction(async (tx) => {
      await tx.banner.update({
        where: { id },
        data: {
          ...(sent as Prisma.BannerUncheckedUpdateInput),
          ...(link === undefined ? {} : actionColumns(link)),
        },
      });
      await this.record(tx, admin, 'BANNER_UPDATED', 'banner', id, dto);
    });
    return this.banner(id);
  }

  private checkBanner(
    platform: HomePlatform,
    b: {
      theme?: string | null;
      mobileImageId?: string | null;
      title?: string | null;
      altText?: string | null;
      startsAt?: Date | null;
      endsAt?: Date | null;
    },
  ): void {
    const problems: FieldError[] = [];
    const web = platform === HomePlatform.WEB;
    if (b.theme && !(web && BANNER_THEMES.includes(b.theme)))
      problems.push({
        field: 'theme',
        message: web
          ? `Choose a theme: ${BANNER_THEMES.join(', ')}.`
          : 'App banners have no themes.',
      });
    if (b.mobileImageId && !web)
      problems.push({
        field: 'mobileImageId',
        message: 'Only website banners have a mobile image.',
      });
    if (!b.title && !b.altText)
      problems.push({
        field: 'altText',
        message:
          'Add a title or an image description, so everyone knows what the banner says.',
      });
    if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt)
      problems.push({
        field: 'endsAt',
        message: 'The end must be after the start.',
      });
    refuse(problems);
  }

  removeBanner(admin: AdminContext, id: string) {
    return this.remove(admin, 'banner', id, 'BANNER_HAS_HISTORY', (tx) =>
      tx.banner.delete({ where: { id } }),
    );
  }

  // ------------------------------------------------------------- collections

  async listCollections(query: CollectionListQueryDto) {
    const { data, meta } = await paginate<CollectionRow>(
      this.prisma.collection,
      {
        where: {
          type: query.type,
          isActive: query.status && query.status === 'ACTIVE',
          ...(query.q
            ? {
                OR: [
                  { title: { contains: query.q, mode: 'insensitive' } },
                  { slug: { contains: query.q.toLowerCase() } },
                ],
              }
            : {}),
        },
        include: COLLECTION_INCLUDE,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    const live = await this.usage.live(
      'collection',
      data.map((c) => c.id),
    );
    return { data: data.map((c) => ({ ...c, isLive: live.has(c.id) })), meta };
  }

  async collection(id: string) {
    const row = await this.prisma.collection.findUnique({
      where: { id },
      include: COLLECTION_DETAIL,
    });
    if (!row) throw new AppError('COLLECTION_NOT_FOUND');
    const usedBy = (await this.usage.of('collection', [id])).get(id) ?? [];
    return {
      ...row,
      products: row.items.map((i) => i.product),
      usedBy,
      isLive: usedBy.some((u) => u.state === 'LIVE'),
    };
  }

  async createCollection(admin: AdminContext, dto: CreateCollectionDto) {
    const { productIds = [], rule, slug: givenSlug, ...fields } = dto;
    this.checkCollection({ type: dto.type, rule, productIds });
    await this.checkProducts(productIds);
    await this.refs.check(dto);
    await this.checkRuleCategories(rule);
    const slug = givenSlug
      ? await this.freeSlug(givenSlug)
      : await this.autoSlug(dto.title);
    const id = await this.saveSlug(slug, () =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.collection.create({
          data: {
            ...(sentValues(fields) as typeof fields),
            slug,
            rule: ruleJson(dto.type, rule),
            items: { create: ordered(productIds) },
          },
        });
        await this.record(
          tx,
          admin,
          'COLLECTION_CREATED',
          'collection',
          row.id,
          dto,
        );
        return row.id;
      }),
    );
    return this.collection(id);
  }

  async updateCollection(
    admin: AdminContext,
    id: string,
    dto: UpdateCollectionDto,
  ) {
    const row = await this.prisma.collection.findUnique({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: 'asc' }, select: { productId: true } },
      },
    });
    if (!row) throw new AppError('COLLECTION_NOT_FOUND');
    const { productIds, rule, slug: givenSlug, ...fields } = dto;
    const type = dto.type ?? row.type;
    const nextRule =
      rule === undefined ? (row.rule as CollectionRuleDto | null) : rule;
    this.checkCollection({
      type,
      rule: nextRule,
      productIds: productIds ?? row.items.map((i) => i.productId),
    });
    if (productIds) await this.checkProducts(productIds);
    await this.refs.check(dto);
    await this.checkRuleCategories(rule);
    const slug = givenSlug ? await this.freeSlug(givenSlug, id) : row.slug;
    await this.saveSlug(slug, () =>
      this.prisma.$transaction(async (tx) => {
        await tx.collection.update({
          where: { id },
          data: {
            ...(sentValues(fields) as Prisma.CollectionUncheckedUpdateInput),
            slug,
            rule: ruleJson(type, nextRule),
            // Also when only the products change: cached homepages notice it by this date.
            updatedAt: new Date(),
          },
        });
        if (productIds) {
          await tx.collectionItem.deleteMany({ where: { collectionId: id } });
          await tx.collectionItem.createMany({
            data: ordered(productIds).map((i) => ({ ...i, collectionId: id })),
          });
        }
        await this.record(
          tx,
          admin,
          'COLLECTION_UPDATED',
          'collection',
          id,
          dto,
        );
      }),
    );
    return this.collection(id);
  }

  private checkCollection(c: {
    type: CollectionType;
    rule?: CollectionRuleDto | null;
    productIds: string[];
  }): void {
    const problems: FieldError[] = [];
    const rule = cleanRule(c.rule);
    if (c.type !== CollectionType.RULE && !c.productIds.length)
      problems.push({
        field: 'productIds',
        message: 'Choose at least one product.',
      });
    if (c.type !== CollectionType.MANUAL && !rule)
      problems.push({
        field: 'rule',
        message: 'Add at least one condition to the rule.',
      });
    if (
      rule?.minPrice !== undefined &&
      rule.maxPrice !== undefined &&
      rule.minPrice > rule.maxPrice
    )
      problems.push({
        field: 'rule.maxPrice',
        message: 'Maximum price must not be below the minimum price.',
      });
    for (const [code, values] of Object.entries(rule?.attributes ?? {}))
      if (
        !/^[a-z0-9_]{1,60}$/.test(code) ||
        !Array.isArray(values) ||
        !values.length ||
        values.length > 30 ||
        !values.every((v) => typeof v === 'string' && v && v.length <= 100)
      )
        problems.push({
          field: 'rule.attributes',
          message: `“${code.slice(0, 60)}” needs a list of up to 30 values, for example ["Party"].`,
        });
    refuse(problems);
  }

  private async checkProducts(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const found = await this.prisma.catalogProduct.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true },
    });
    const missing = ids.length - found.length;
    if (missing)
      refuse([
        {
          field: 'productIds',
          message: `${missing} of the chosen products no longer exist.`,
        },
      ]);
  }

  private async checkRuleCategories(
    rule?: CollectionRuleDto | null,
  ): Promise<void> {
    for (const categoryId of rule?.categoryIds ?? [])
      await this.refs.check({ categoryId });
  }

  removeCollection(admin: AdminContext, id: string) {
    return this.remove(admin, 'collection', id, 'COLLECTION_IN_USE', (tx) =>
      tx.collection.delete({ where: { id } }),
    );
  }

  private async freeSlug(text: string, exceptId?: string): Promise<string> {
    const slug = slugify(text, SLUG_MAX);
    if (!slug) throw new AppError('SLUG_INVALID', { field: 'slug' });
    const taken = await this.prisma.collection.findUnique({ where: { slug } });
    if (taken && taken.id !== exceptId) throw slugTaken(slug);
    return slug;
  }

  private async autoSlug(title: string): Promise<string> {
    const base = slugify(title, SLUG_MAX - 5) || 'collection';
    const taken = await this.prisma.collection.findUnique({
      where: { slug: base },
    });
    return taken ? `${base}-${randomBytes(2).toString('hex')}` : base;
  }

  private async saveSlug<T>(slug: string, save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (err) {
      if (isDuplicate(err)) throw slugTaken(slug);
      throw err;
    }
  }

  // --------------------------------------------------------------- campaigns

  async listCampaigns(query: CampaignListQueryDto) {
    const now = new Date();
    const { data, meta } = await paginate<CampaignRow>(
      this.prisma.campaign,
      {
        where: {
          ...spanWhere(query.status, now),
          ...(query.q
            ? { name: { contains: query.q, mode: 'insensitive' } }
            : {}),
        },
        include: CAMPAIGN_INCLUDE,
        orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { data: await this.withLive('campaign', data, now), meta };
  }

  async campaign(id: string) {
    const row = await this.prisma.campaign.findUnique({
      where: { id },
      include: CAMPAIGN_INCLUDE,
    });
    if (!row) throw new AppError('CAMPAIGN_NOT_FOUND');
    return this.withUsage('campaign', row);
  }

  async createCampaign(admin: AdminContext, dto: CreateCampaignDto) {
    assertSpan(dto);
    await this.refs.check({ collectionId: dto.collectionId });
    const id = await this.prisma.$transaction(async (tx) => {
      const row = await tx.campaign.create({ data: { ...dto } });
      await this.record(tx, admin, 'CAMPAIGN_CREATED', 'campaign', row.id, dto);
      return row.id;
    });
    return this.campaign(id);
  }

  async updateCampaign(
    admin: AdminContext,
    id: string,
    dto: UpdateCampaignDto,
  ) {
    const row = await this.prisma.campaign.findUnique({ where: { id } });
    if (!row) throw new AppError('CAMPAIGN_NOT_FOUND');
    assertSpan({
      startsAt: dto.startsAt ?? row.startsAt,
      endsAt: dto.endsAt ?? row.endsAt,
    });
    await this.refs.check({ collectionId: dto.collectionId });
    await this.prisma.$transaction(async (tx) => {
      await tx.campaign.update({
        where: { id },
        data: sentValues(dto) as Prisma.CampaignUncheckedUpdateInput,
      });
      await this.record(tx, admin, 'CAMPAIGN_UPDATED', 'campaign', id, dto);
    });
    return this.campaign(id);
  }

  removeCampaign(admin: AdminContext, id: string) {
    return this.remove(admin, 'campaign', id, 'CAMPAIGN_IN_USE', (tx) =>
      tx.campaign.delete({ where: { id } }),
    );
  }

  // ----------------------------------------------------------------- shared

  private async withLive<
    T extends {
      id: string;
      isActive: boolean;
      startsAt: Date | null;
      endsAt: Date | null;
    },
  >(kind: UsageKind, rows: T[], now: Date) {
    const live = await this.usage.live(
      kind,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      ...r,
      status: spanStatus(r, now),
      isLive: live.has(r.id),
    }));
  }

  private async withUsage<
    T extends {
      id: string;
      isActive: boolean;
      startsAt: Date | null;
      endsAt: Date | null;
    },
  >(kind: UsageKind, row: T) {
    const usedBy = (await this.usage.of(kind, [row.id])).get(row.id) ?? [];
    return {
      ...row,
      status: spanStatus(row, new Date()),
      usedBy,
      isLive: usedBy.some((u) => u.state === 'LIVE'),
    };
  }

  /** Deletes a row nothing points at; foreign keys also guard old homepage versions. */
  private async remove(
    admin: AdminContext,
    kind: UsageKind,
    id: string,
    inUse: 'BANNER_HAS_HISTORY' | 'COLLECTION_IN_USE' | 'CAMPAIGN_IN_USE',
    del: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ): Promise<{ id: string }> {
    const usedBy = (await this[kind](id)).usedBy; // 404 when it does not exist
    const linked = kind === 'collection' && (await this.isLinkTarget(id));
    if (usedBy.length || linked)
      throw new AppError(inUse, { details: { usedBy } });
    try {
      await this.prisma.$transaction(async (tx) => {
        await del(tx);
        await this.record(
          tx,
          admin,
          `${kind.toUpperCase()}_DELETED`,
          kind,
          id,
          {},
        );
      });
    } catch (err) {
      if (isReferenced(err)) throw new AppError(inUse);
      throw err;
    }
    return { id };
  }

  /** A link to a collection has no foreign key, so it is looked for here. */
  private async isLinkTarget(id: string): Promise<boolean> {
    const link = {
      actionType: HomeActionType.COLLECTION,
      actionTargetId: id,
    };
    const [items, banners] = await Promise.all([
      this.prisma.homeSectionItem.count({
        where: {
          ...link,
          section: { version: { status: { not: HomeVersionStatus.DRAFT } } },
        },
      }),
      this.prisma.banner.count({ where: link }),
    ]);
    return items + banners > 0;
  }

  private record(
    tx: Prisma.TransactionClient,
    admin: AdminContext,
    action: string,
    entityType: UsageKind,
    entityId: string,
    changes: object,
  ) {
    return this.audit.record(
      admin,
      { action, entityType, entityId, changes: { ...changes } },
      tx,
    );
  }
}

// ----------------------------------------------------------------- helpers

const slugTaken = (slug: string) =>
  new AppError('COLLECTION_SLUG_TAKEN', { params: { slug }, field: 'slug' });

const ordered = (productIds: string[]) =>
  productIds.map((productId, sortOrder) => ({ productId, sortOrder }));

const cleanRule = (rule?: CollectionRuleDto | null) =>
  cleanFilters(rule as never) as CollectionRuleDto | null;

/** MANUAL collections keep no rule. */
function ruleJson(type: CollectionType, rule?: CollectionRuleDto | null) {
  const clean = type === CollectionType.MANUAL ? null : cleanRule(rule);
  return clean ? (clean as unknown as Prisma.InputJsonObject) : Prisma.DbNull;
}

function assertSpan(span: { startsAt: Date; endsAt: Date }): void {
  if (span.endsAt <= span.startsAt)
    refuse([{ field: 'endsAt', message: 'The end must be after the start.' }]);
}

export const isOnSale = (product: {
  catalogStatus: CatalogStatus;
  deletedAt: Date | null;
}) => !product.deletedAt && product.catalogStatus === CatalogStatus.ACTIVE;
