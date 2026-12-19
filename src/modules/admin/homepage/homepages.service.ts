import { Injectable } from '@nestjs/common';
import {
  DeliveryType,
  HomeContentSource,
  HomePageVersion,
  HomePlatform,
  HomeVersionStatus,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import {
  ActionInput,
  actionColumns,
  actionInput,
} from '@/modules/homepage/actions';
import {
  ALL_TAB,
  contentLinks,
  publishProblems,
} from '@/modules/homepage/content-rules';
import { HomeContentService } from '@/modules/homepage/home-content.service';
import { HomeLinkService } from '@/modules/homepage/home-link.service';
import { HomeVersionService } from '@/modules/homepage/home-version.service';
import {
  GroupContent,
  SectionContent,
  VersionContent,
} from '@/modules/homepage/home.query';
import {
  ITEM_FIELDS,
  ItemInput,
  SECTION_RULES,
  SectionInput,
  itemProblems,
  sectionSettingProblems,
} from '@/modules/homepage/section-rules';
import { slugify } from '@/modules/seller/products/catalog-rules';
import { deliveryView, pickTab } from '@/modules/user/home/home.service';
import { checkDelivery } from '@/modules/user/shopping/delivery';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  CreateDraftDto,
  CreateHomeItemDto,
  CreateHomeSectionDto,
  HomePageQueryDto,
  PreviewDto,
  PublishDto,
  ReorderDto,
  RollbackDto,
  ScheduleDto,
  UpdateHomeItemDto,
  UpdateHomeSectionDto,
} from './dto';
import { HomeRefsService, isDuplicate, refuse } from './home-refs.service';
import { sentValues } from './sent-values';

type Tx = Prisma.TransactionClient;

export const MAX_SECTIONS = 40;

/** Admin address of a picture: drafts use pictures that shoppers cannot load yet. */
export const adminMediaUrl = (id: string) =>
  `/admin/homepages/media/${id}/file`;

export type VersionState = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'PAST';

export interface AdminRef {
  id: string;
  name: string;
}

export interface VersionRow {
  id: string;
  platform: HomePlatform;
  number: number;
  revision: number;
  state: VersionState;
  publishAt: Date | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: AdminRef | null;
  publishedBy: AdminRef | null;
}

export interface PreviewIssue {
  /** ERROR stops publishing; WARNING: shoppers will not see it. */
  level: 'ERROR' | 'WARNING';
  sectionKey: string | null;
  message: string;
}

/**
 * The homepages of the app and the website. Each has its own versions: admins change a draft
 * while shoppers keep seeing the live one, and publishing swaps them in one update.
 *
 * Every draft change names the `revision` it was made on and raises it, in one transaction with
 * the change itself. Two admins working at once therefore never overwrite each other silently.
 */
@Injectable()
export class AdminHomepagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly versions: HomeVersionService,
    private readonly content: HomeContentService,
    private readonly links: HomeLinkService,
    private readonly refs: HomeRefsService,
  ) {}

  // ---------------------------------------------------------------- overview

  /** Per platform: what is live, what is being edited and what is waiting. */
  async overview() {
    const now = new Date();
    return Promise.all(
      Object.values(HomePlatform).map(async (platform) => {
        const [live, draft, scheduled] = await Promise.all([
          this.versions.live(platform, now),
          this.prisma.homePageVersion.findFirst({
            where: { platform, status: HomeVersionStatus.DRAFT },
          }),
          this.prisma.homePageVersion.findFirst({
            where: {
              platform,
              status: HomeVersionStatus.SCHEDULED,
              publishAt: { gt: now },
            },
          }),
        ]);
        const liveRow = live
          ? await this.prisma.homePageVersion.findUnique({
              where: { id: live.id },
            })
          : null;
        const rows = await this.describe(
          [liveRow, draft, scheduled].filter((v) => v !== null),
          live?.id,
          now,
        );
        const find = (state: VersionState) =>
          rows.find((r) => r.state === state) ?? null;
        return {
          platform,
          live: find('LIVE'),
          draft: find('DRAFT'),
          scheduled: find('SCHEDULED'),
        };
      }),
    );
  }

  /** Every version, newest first. */
  async list(platform: HomePlatform, query: HomePageQueryDto) {
    const now = new Date();
    const [live, { data, meta }] = await Promise.all([
      this.versions.live(platform, now),
      paginate<HomePageVersion>(
        this.prisma.homePageVersion,
        { where: { platform }, orderBy: { number: 'desc' } },
        { page: query.page, per_page: query.limit ?? 20 },
      ),
    ]);
    return { data: await this.describe(data, live?.id, now), meta };
  }

  private async describe(
    versions: HomePageVersion[],
    liveId: string | undefined,
    now: Date,
  ): Promise<VersionRow[]> {
    const ids = versions.flatMap((v) =>
      [v.createdById, v.publishedById].filter((id): id is string => !!id),
    );
    const admins = ids.length
      ? await this.prisma.admin.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : [];
    const admin = (id: string | null) =>
      admins.find((a) => a.id === id) ?? null;
    return versions.map((v) => ({
      ...v,
      state: versionState(v, liveId, now),
      createdBy: admin(v.createdById),
      publishedBy: admin(v.publishedById),
    }));
  }

  // ------------------------------------------------------------------- draft

  /** The draft with its sections and items; null when there is none. */
  async draft(platform: HomePlatform): Promise<VersionContent | null> {
    const row = await this.prisma.homePageVersion.findFirst({
      where: { platform, status: HomeVersionStatus.DRAFT },
      select: { id: true },
    });
    return row && this.versions.content(row.id);
  }

  private async requireDraft(
    platform: HomePlatform,
    revision?: number,
  ): Promise<VersionContent> {
    const draft = await this.draft(platform);
    if (!draft) throw new AppError('HOMEPAGE_NO_DRAFT');
    if (revision !== undefined && draft.revision !== revision)
      throw changed(draft.revision);
    return draft;
  }

  async createDraft(
    admin: AdminContext,
    platform: HomePlatform,
    dto: CreateDraftDto,
  ): Promise<VersionContent> {
    if (dto.fromVersionId) {
      const source = await this.prisma.homePageVersion.findFirst({
        where: { id: dto.fromVersionId, platform },
        select: { id: true },
      });
      if (!source)
        throw new AppError('HOMEPAGE_VERSION_NOT_FOUND', {
          field: 'fromVersionId',
        });
    }
    const sourceId =
      dto.fromVersionId ?? (await this.versions.live(platform))?.id ?? null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const draft = await newVersion(tx, platform, {
          createdById: admin.userId,
          sourceVersionId: sourceId,
        });
        if (sourceId) await copySections(tx, sourceId, draft.id);
        await this.record(tx, admin, 'HOMEPAGE_DRAFT_CREATED', draft, {
          from: sourceId,
        });
      });
    } catch (err) {
      if (isDuplicate(err)) throw new AppError('HOMEPAGE_DRAFT_EXISTS');
      throw err;
    }
    return this.requireDraft(platform);
  }

  /**
   * Runs a change of the draft in one transaction. The first statement raises the revision, only
   * from the one the admin saw, and locks the draft: a second change waits and is then refused.
   */
  private async edit(
    admin: AdminContext,
    platform: HomePlatform,
    revision: number,
    change: Record<string, unknown>,
    apply: (tx: Tx, draftId: string) => Promise<unknown>,
  ): Promise<VersionContent> {
    await this.prisma.$transaction(async (tx) => {
      const draft = await tx.homePageVersion.findFirst({
        where: { platform, status: HomeVersionStatus.DRAFT },
      });
      if (!draft) throw new AppError('HOMEPAGE_NO_DRAFT');
      const { count } = await tx.homePageVersion.updateMany({
        where: { id: draft.id, status: HomeVersionStatus.DRAFT, revision },
        data: { revision: { increment: 1 } },
      });
      if (!count) throw changed(draft.revision);
      await apply(tx, draft.id);
      await this.record(tx, admin, 'HOMEPAGE_DRAFT_CHANGED', draft, change);
    });
    return this.requireDraft(platform);
  }

  // ---------------------------------------------------------------- sections

  async addSection(
    admin: AdminContext,
    platform: HomePlatform,
    dto: CreateHomeSectionDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    if (draft.sections.length >= MAX_SECTIONS)
      throw new AppError('HOMEPAGE_SECTION_LIMIT', {
        params: { max: MAX_SECTIONS },
      });
    const settings: SectionInput = {
      type: dto.type,
      source: dto.source ?? SECTION_RULES[dto.type].sources[0],
      fillSource: dto.fillSource ?? null,
      tabId: dto.tabId ?? null,
      collectionId: dto.collectionId ?? null,
      campaignId: dto.campaignId ?? null,
      itemLimit: dto.itemLimit ?? null,
      startsAt: dto.startsAt ?? null,
      endsAt: dto.endsAt ?? null,
    };
    refuse(sectionSettingProblems(platform, settings));
    await this.refs.check(settings);

    const keys = draft.sections.map((s) => s.key);
    const key = dto.key
      ? slugify(dto.key, 60)
      : freeKey(slugify(dto.title ?? dto.type, 55) || 'section', keys);
    if (!key)
      refuse([{ field: 'key', message: 'Use letters, digits and hyphens.' }]);
    if (keys.includes(key))
      throw new AppError('HOMEPAGE_SECTION_KEY_TAKEN', {
        params: { key },
        field: 'key',
      });

    return this.edit(
      admin,
      platform,
      dto.revision,
      { added: 'section', key, type: dto.type },
      (tx, versionId) =>
        tx.homeSection.create({
          data: {
            versionId,
            key,
            ...settings,
            title: dto.title || null,
            subtitle: dto.subtitle || null,
            deliveryType: dto.deliveryType ?? null,
            isVisible: dto.isVisible ?? true,
            sortOrder: nextOrder(draft.sections),
          },
        }),
    );
  }

  async updateSection(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    dto: UpdateHomeSectionDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    const section = findSection(draft, sectionId);
    const { revision, ...fields } = dto;
    const sent = sentValues(fields);
    const settings: SectionInput = {
      type: section.type,
      source: section.source,
      fillSource: section.fillSource,
      tabId: section.tabId,
      collectionId: section.collectionId,
      campaignId: section.campaignId,
      itemLimit: section.itemLimit,
      startsAt: section.startsAt,
      endsAt: section.endsAt,
      ...pick(sent, SETTING_FIELDS),
    };
    refuse(sectionSettingProblems(platform, settings));
    await this.refs.check(pick(sent, SETTING_FIELDS));

    return this.edit(
      admin,
      platform,
      revision,
      { changed: 'section', key: section.key, ...sent },
      (tx) =>
        tx.homeSection.update({
          where: { id: sectionId },
          data: sent as Prisma.HomeSectionUncheckedUpdateInput,
        }),
    );
  }

  async removeSection(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    revision: number,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, revision);
    const { key } = findSection(draft, sectionId);
    return this.edit(
      admin,
      platform,
      revision,
      { removed: 'section', key },
      (tx) => tx.homeSection.delete({ where: { id: sectionId } }),
    );
  }

  async reorderSections(
    admin: AdminContext,
    platform: HomePlatform,
    dto: ReorderDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    assertSameIds(
      dto.ids,
      draft.sections.map((s) => s.id),
    );
    return this.edit(
      admin,
      platform,
      dto.revision,
      { reordered: 'sections' },
      async (tx) => {
        for (const [sortOrder, id] of dto.ids.entries())
          await tx.homeSection.update({ where: { id }, data: { sortOrder } });
      },
    );
  }

  // ------------------------------------------------------------------- items

  async addItem(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    dto: CreateHomeItemDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    const section = findSection(draft, sectionId);
    const group = dto.parentId
      ? section.items.find((i) => i.id === dto.parentId)
      : undefined;
    const rule = SECTION_RULES[section.type];
    if (dto.parentId && (!group || rule.item !== 'GROUP'))
      throw new AppError('HOMEPAGE_ITEM_NOT_FOUND', { field: 'parentId' });

    const input = itemInput(dto);
    refuse([
      ...itemProblems(section.type, input, group !== undefined),
      ...sourceProblems(section),
    ]);
    assertRoom(section, group, dto.slot ?? null, platform);
    await this.refs.check(
      { ...input, action: dto.action as ActionInput | null | undefined },
      platform,
    );

    return this.edit(
      admin,
      platform,
      dto.revision,
      { added: 'item', section: section.key },
      (tx) =>
        tx.homeSectionItem.create({
          data: {
            sectionId,
            parentId: group?.id ?? null,
            sortOrder: nextOrder(group ? group.children : section.items),
            ...itemColumns(input),
            ...actionColumns(dto.action as ActionInput | null),
          },
        }),
    );
  }

  async updateItem(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    itemId: string,
    dto: UpdateHomeItemDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    const section = findSection(draft, sectionId);
    const { item, group } = findItem(section, itemId);
    const { revision, ...fields } = dto;
    const sent = sentValues(fields) as ItemInput;
    const action =
      sent.action === undefined
        ? actionInput(item)
        : (sent.action as ActionInput | null);
    const input: ItemInput = { ...itemInput(item), ...sent, action };
    refuse(itemProblems(section.type, input, group !== undefined));
    if (sent.slot !== undefined && sent.slot !== item.slot)
      assertRoom(section, group, sent.slot, platform);
    await this.refs.check(
      { ...sent, action: sent.action === undefined ? null : action },
      platform,
    );

    return this.edit(
      admin,
      platform,
      revision,
      { changed: 'item', section: section.key, itemId, ...sent },
      (tx) =>
        tx.homeSectionItem.update({
          where: { id: itemId },
          data: {
            ...itemColumns(input),
            ...(sent.action === undefined ? {} : actionColumns(action)),
          },
        }),
    );
  }

  async removeItem(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    itemId: string,
    revision: number,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, revision);
    const section = findSection(draft, sectionId);
    findItem(section, itemId);
    return this.edit(
      admin,
      platform,
      revision,
      { removed: 'item', section: section.key, itemId },
      (tx) => tx.homeSectionItem.delete({ where: { id: itemId } }),
    );
  }

  /** The items of the section, or the tiles of one of its groups: whichever list the ids are from. */
  async reorderItems(
    admin: AdminContext,
    platform: HomePlatform,
    sectionId: string,
    dto: ReorderDto,
  ): Promise<VersionContent> {
    const draft = await this.requireDraft(platform, dto.revision);
    const section = findSection(draft, sectionId);
    const list =
      section.items.find((g) => g.children.some((c) => c.id === dto.ids[0]))
        ?.children ?? section.items;
    assertSameIds(
      dto.ids,
      list.map((i) => i.id),
    );
    return this.edit(
      admin,
      platform,
      dto.revision,
      { reordered: 'items', section: section.key },
      async (tx) => {
        for (const [sortOrder, id] of dto.ids.entries())
          await tx.homeSectionItem.update({
            where: { id },
            data: { sortOrder },
          });
      },
    );
  }

  // ------------------------------------------------------- preview & publish

  /** The draft as shoppers would see it now, and everything they would not see. */
  async preview(platform: HomePlatform, dto: PreviewDto) {
    const draft = await this.requireDraft(platform);
    const now = new Date();
    const deliveryType = dto.deliveryType ?? DeliveryType.STANDARD;
    const [tabs, delivery, setting] = await Promise.all([
      platform === HomePlatform.APP ? this.versions.tabs() : [],
      checkDelivery(this.prisma, dto, now),
      this.versions.deliverySetting(deliveryType),
    ]);
    const tab = pickTab(tabs, dto.tab);
    const [built, blockers] = await Promise.all([
      this.content.build(draft.sections, {
        platform,
        now,
        tab,
        delivery,
        mediaUrl: adminMediaUrl,
      }),
      this.blockers(platform, draft.sections, now),
    ]);
    const issues: PreviewIssue[] = [
      ...blockers.map((message) => ({
        level: 'ERROR' as const,
        sectionKey: null,
        message,
      })),
      ...built.issues.map((issue) => ({ level: 'WARNING' as const, ...issue })),
    ];
    return {
      homepage: {
        platform,
        version: draft.number,
        serverTime: now,
        delivery: deliveryView(delivery, setting),
        sections: built.sections,
        selectedTab: tab?.key ?? ALL_TAB,
        tabs: tabs.map(({ key, label }) => ({ key, label })),
      },
      issues,
    };
  }

  private async blockers(
    platform: HomePlatform,
    sections: SectionContent[],
    when: Date,
  ): Promise<string[]> {
    const tree = await this.links.categories();
    const targets = await this.links.load(contentLinks(sections), tree);
    return publishProblems(platform, sections, targets, tree, when);
  }

  /** The draft becomes the live version at once. */
  async publish(
    admin: AdminContext,
    platform: HomePlatform,
    dto: PublishDto,
  ): Promise<VersionRow> {
    return this.release(admin, platform, dto, new Date(), 'PUBLISHED');
  }

  /** The draft goes live by itself at `publishAt`; until then the current version stays. */
  async schedule(
    admin: AdminContext,
    platform: HomePlatform,
    dto: ScheduleDto,
  ): Promise<VersionRow> {
    if (dto.publishAt <= new Date())
      throw new AppError('HOMEPAGE_SCHEDULE_IN_PAST', { field: 'publishAt' });
    await this.settleSchedule(platform);
    return this.release(admin, platform, dto, dto.publishAt, 'SCHEDULED');
  }

  private async release(
    admin: AdminContext,
    platform: HomePlatform,
    dto: PublishDto,
    publishAt: Date,
    status: 'PUBLISHED' | 'SCHEDULED',
  ): Promise<VersionRow> {
    const draft = await this.requireDraft(platform, dto.revision);
    const blockers = await this.blockers(platform, draft.sections, publishAt);
    if (blockers.length)
      throw new AppError('HOMEPAGE_NOT_PUBLISHABLE', { details: { blockers } });
    try {
      await this.prisma.$transaction(async (tx) => {
        // Still the revision that was checked above: an edit in between is never published.
        const { count } = await tx.homePageVersion.updateMany({
          where: {
            id: draft.id,
            status: HomeVersionStatus.DRAFT,
            revision: dto.revision,
          },
          data: {
            status: HomeVersionStatus[status],
            publishAt,
            publishedById: admin.userId,
            note: dto.note || null,
          },
        });
        if (!count) throw changed();
        await this.record(tx, admin, `HOMEPAGE_${status}`, draft, {
          publishAt,
          note: dto.note,
        });
      });
    } catch (err) {
      if (isDuplicate(err)) throw new AppError('HOMEPAGE_SCHEDULE_EXISTS');
      throw err;
    }
    return this.version(draft.id);
  }

  /** Back to a draft. Refused while another draft exists, which it would replace. */
  async cancelSchedule(
    admin: AdminContext,
    platform: HomePlatform,
  ): Promise<VersionContent> {
    await this.settleSchedule(platform);
    const scheduled = await this.prisma.homePageVersion.findFirst({
      where: { platform, status: HomeVersionStatus.SCHEDULED },
    });
    if (!scheduled) throw new AppError('HOMEPAGE_NO_SCHEDULE');
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.homePageVersion.updateMany({
          where: {
            id: scheduled.id,
            status: HomeVersionStatus.SCHEDULED,
            publishAt: { gt: new Date() },
          },
          data: {
            status: HomeVersionStatus.DRAFT,
            publishAt: null,
            publishedById: null,
            revision: { increment: 1 },
          },
        });
        if (!count) throw new AppError('HOMEPAGE_NO_SCHEDULE');
        await this.record(tx, admin, 'HOMEPAGE_SCHEDULE_CANCELLED', scheduled, {
          publishAt: scheduled.publishAt,
        });
      });
    } catch (err) {
      if (isDuplicate(err)) throw new AppError('HOMEPAGE_DRAFT_EXISTS');
      throw err;
    }
    return this.requireDraft(platform);
  }

  /**
   * An earlier version goes live again, as a new version with the same sections. Prices, stock and
   * anything turned off since then are read fresh, so only the arrangement goes back.
   */
  async rollback(
    admin: AdminContext,
    platform: HomePlatform,
    dto: RollbackDto,
  ): Promise<VersionRow> {
    const now = new Date();
    const [source, live] = await Promise.all([
      this.prisma.homePageVersion.findFirst({
        where: { id: dto.versionId, platform },
      }),
      this.versions.live(platform, now),
    ]);
    if (!source)
      throw new AppError('HOMEPAGE_VERSION_NOT_FOUND', { field: 'versionId' });
    if (source.id === live?.id) throw new AppError('HOMEPAGE_VERSION_IS_LIVE');
    if (versionState(source, live?.id, now) !== 'PAST')
      throw new AppError('HOMEPAGE_VERSION_NOT_RELEASED', {
        field: 'versionId',
      });

    const id = await this.prisma.$transaction(async (tx) => {
      const version = await newVersion(tx, platform, {
        status: HomeVersionStatus.PUBLISHED,
        publishAt: now,
        createdById: admin.userId,
        publishedById: admin.userId,
        sourceVersionId: source.id,
        note: `Back to version ${source.number}: ${dto.reason}`.slice(0, 500),
      });
      await copySections(tx, source.id, version.id);
      await this.record(
        tx,
        admin,
        'HOMEPAGE_ROLLED_BACK',
        version,
        { from: live?.number ?? null, to: source.number },
        dto.reason,
      );
      return version.id;
    });
    return this.version(id);
  }

  private async version(id: string): Promise<VersionRow> {
    const row = await this.prisma.homePageVersion.findUniqueOrThrow({
      where: { id },
    });
    const now = new Date();
    const live = await this.versions.live(row.platform, now);
    return (await this.describe([row], live?.id, now))[0];
  }

  /** A schedule whose time has come is simply a published version; this writes it down. */
  private settleSchedule(platform: HomePlatform) {
    return this.prisma.homePageVersion.updateMany({
      where: {
        platform,
        status: HomeVersionStatus.SCHEDULED,
        publishAt: { lte: new Date() },
      },
      data: { status: HomeVersionStatus.PUBLISHED },
    });
  }

  private record(
    tx: Tx,
    admin: AdminContext,
    action: string,
    version: { id: string; platform: HomePlatform; number: number },
    changes: Record<string, unknown>,
    reason?: string,
  ) {
    return this.audit.record(
      admin,
      {
        action,
        entityType: 'home_page_version',
        entityId: version.id,
        reason,
        changes: {
          platform: version.platform,
          number: version.number,
          ...changes,
        },
      },
      tx,
    );
  }
}

// ----------------------------------------------------------------- helpers

const changed = (revision?: number) =>
  new AppError('HOMEPAGE_DRAFT_CHANGED', {
    details: revision === undefined ? undefined : { revision },
  });

export function versionState(
  version: Pick<HomePageVersion, 'id' | 'status' | 'publishAt'>,
  liveId: string | undefined,
  now: Date,
): VersionState {
  if (version.status === HomeVersionStatus.DRAFT) return 'DRAFT';
  if (version.id === liveId) return 'LIVE';
  return version.publishAt && version.publishAt > now ? 'SCHEDULED' : 'PAST';
}

/** The next number of the platform; the lock keeps two admins from taking the same one. */
async function newVersion(
  tx: Tx,
  platform: HomePlatform,
  data: Omit<
    Prisma.HomePageVersionUncheckedCreateInput,
    'platform' | 'number' | 'sections'
  >,
): Promise<HomePageVersion> {
  const lock = platform === HomePlatform.APP ? 7_160_010 : 7_160_011;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lock}::bigint)`;
  const { _max } = await tx.homePageVersion.aggregate({
    where: { platform },
    _max: { number: true },
  });
  return tx.homePageVersion.create({
    data: { ...data, platform, number: (_max.number ?? 0) + 1 },
  });
}

/** Copies every section and item of a version; keys stay, ids are new. */
async function copySections(tx: Tx, fromId: string, toId: string) {
  const sections = await tx.homeSection.findMany({
    where: { versionId: fromId },
    include: { items: true },
  });
  if (!sections.length) return;
  const sectionIds = new Map(sections.map((s) => [s.id, randomUUID()]));
  const items = sections.flatMap((s) => s.items);
  const itemIds = new Map(items.map((i) => [i.id, randomUUID()]));

  await tx.homeSection.createMany({
    data: sections.map((s) => ({
      ...omit(s, 'items', 'createdAt', 'updatedAt'),
      id: sectionIds.get(s.id),
      versionId: toId,
    })),
  });
  // Groups before the tiles inside them.
  const ordered = [...items].sort(
    (a, b) => Number(a.parentId !== null) - Number(b.parentId !== null),
  );
  if (ordered.length)
    await tx.homeSectionItem.createMany({
      data: ordered.map((i) => ({
        ...omit(i, 'createdAt', 'updatedAt'),
        id: itemIds.get(i.id),
        sectionId: sectionIds.get(i.sectionId)!,
        parentId: i.parentId && itemIds.get(i.parentId),
        actionFilters: i.actionFilters ?? Prisma.DbNull,
      })),
    });
}

function omit<T extends object, K extends keyof T>(
  row: T,
  ...keys: K[]
): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(row).filter(([k]) => !keys.includes(k as K)),
  ) as Omit<T, K>;
}

function findSection(draft: VersionContent, id: string): SectionContent {
  const section = draft.sections.find((s) => s.id === id);
  if (!section) throw new AppError('HOMEPAGE_SECTION_NOT_FOUND');
  return section;
}

function findItem(section: SectionContent, id: string) {
  for (const item of section.items) {
    if (item.id === id) return { item, group: undefined };
    const child = item.children.find((c) => c.id === id);
    if (child) return { item: child, group: item };
  }
  throw new AppError('HOMEPAGE_ITEM_NOT_FOUND');
}

/** Sections that choose their own content take no items. */
function sourceProblems(section: SectionContent) {
  const chosen: HomeContentSource[] = [
    HomeContentSource.MANUAL,
    HomeContentSource.HYBRID,
  ];
  return chosen.includes(section.source)
    ? []
    : [
        {
          field: 'sectionId',
          message:
            'This section chooses its own content. Set its source to MANUAL or HYBRID first.',
        },
      ];
}

function assertRoom(
  section: SectionContent,
  group: GroupContent | undefined,
  slot: ItemInput['slot'],
  platform: HomePlatform,
): void {
  const rule = SECTION_RULES[section.type];
  const slotRule = rule.slots?.find((s) => s.slot === slot);
  const [have, max] = group
    ? [group.children.length, rule.children![1]]
    : slotRule
      ? [section.items.filter((i) => i.slot === slot).length, slotRule.count[1]]
      : [section.items.length, rule.platforms[platform]![1]];
  if (have >= max)
    throw new AppError('HOMEPAGE_ITEM_LIMIT', { params: { max } });
}

function assertSameIds(sent: string[], existing: string[]): void {
  const unique = new Set(sent);
  if (
    unique.size !== sent.length ||
    sent.length !== existing.length ||
    !existing.every((id) => unique.has(id))
  )
    throw new AppError('HOMEPAGE_ORDER_MISMATCH', { field: 'ids' });
}

const nextOrder = (rows: { sortOrder: number }[]) =>
  rows.reduce((max, r) => Math.max(max, r.sortOrder + 1), 0);

function freeKey(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++)
    if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

const SETTING_FIELDS = [
  'source',
  'fillSource',
  'tabId',
  'collectionId',
  'campaignId',
  'itemLimit',
  'startsAt',
  'endsAt',
] as const;

const COLUMN_FIELDS = [
  ...new Set(
    Object.values(ITEM_FIELDS).flatMap(({ needs, takes }) => [
      ...needs,
      ...takes,
    ]),
  ),
].filter((f) => f !== 'action');

function pick<T extends object, K extends string>(
  source: T,
  keys: readonly K[],
): Pick<T, K & keyof T> {
  return Object.fromEntries(
    Object.entries(source).filter(([k]) => keys.includes(k as K)),
  ) as Pick<T, K & keyof T>;
}

/** The item fields of a request or a row, without the link's columns. */
const itemInput = (source: object): ItemInput => ({
  ...pick(source as ItemInput, ['slot', ...COLUMN_FIELDS] as const),
  action: (source as ItemInput).action,
});

/** Columns of home_section_items for these fields. */
const itemColumns = (input: ItemInput) =>
  sentValues(pick(input, ['slot', ...COLUMN_FIELDS] as const)) as Omit<
    ItemInput,
    'action'
  >;
