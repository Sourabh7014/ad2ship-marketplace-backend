import { Injectable } from '@nestjs/common';
import {
  HomeActionType,
  HomeContentSource,
  HomePlatform,
  HomeVersionStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { HomeVersionService } from '@/modules/homepage/home-version.service';

export type UsageState = 'LIVE' | 'SCHEDULED' | 'DRAFT';
export type UsageKind = 'banner' | 'collection' | 'campaign';

/** One place on a homepage that shows a banner, collection or campaign. */
export interface Usage {
  platform: HomePlatform;
  state: UsageState;
  sectionKey: string;
  sectionTitle: string | null;
}

const SECTION = {
  select: {
    key: true,
    title: true,
    version: { select: { id: true, platform: true, status: true } },
  },
} satisfies Prisma.HomeSectionDefaultArgs;
type SectionRow = Prisma.HomeSectionGetPayload<typeof SECTION>;

/**
 * Where shared content is used: on the live homepages, on scheduled ones and in drafts. Admins see
 * it before a change that shoppers would notice.
 */
@Injectable()
export class HomeUsageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly versions: HomeVersionService,
  ) {}

  async of(kind: UsageKind, ids: string[]): Promise<Map<string, Usage[]>> {
    const usages = new Map<string, Usage[]>(ids.map((id) => [id, []]));
    if (!ids.length) return usages;
    const live = await this.liveIds();
    const version: Prisma.HomePageVersionWhereInput = {
      OR: [
        {
          status: {
            in: [HomeVersionStatus.DRAFT, HomeVersionStatus.SCHEDULED],
          },
        },
        { id: { in: live } },
      ],
    };
    const add = (id: string | null | undefined, section: SectionRow) => {
      const list = id ? usages.get(id) : undefined;
      if (!list) return;
      const usage: Usage = {
        platform: section.version.platform,
        state: live.includes(section.version.id)
          ? 'LIVE'
          : section.version.status === HomeVersionStatus.DRAFT
            ? 'DRAFT'
            : 'SCHEDULED',
        sectionKey: section.key,
        sectionTitle: section.title,
      };
      if (
        !list.some(
          (u) =>
            u.sectionKey === usage.sectionKey &&
            u.state === usage.state &&
            u.platform === usage.platform,
        )
      )
        list.push(usage);
    };

    if (kind === 'banner') {
      const items = await this.prisma.homeSectionItem.findMany({
        where: { bannerId: { in: ids }, section: { version } },
        select: { bannerId: true, section: SECTION },
      });
      items.forEach((i) => add(i.bannerId, i.section));
    } else if (kind === 'campaign') {
      const [sections, items] = await Promise.all([
        this.prisma.homeSection.findMany({
          where: {
            version,
            OR: [
              { campaignId: { in: ids } },
              // Names no campaign: whichever runs may appear there.
              { campaignId: null, source: HomeContentSource.CAMPAIGN },
            ],
          },
          select: { campaignId: true, ...SECTION.select },
        }),
        this.prisma.homeSectionItem.findMany({
          where: { banner: { campaignId: { in: ids } }, section: { version } },
          select: {
            banner: { select: { campaignId: true } },
            section: SECTION,
          },
        }),
      ]);
      for (const s of sections)
        for (const id of s.campaignId ? [s.campaignId] : ids) add(id, s);
      items.forEach((i) => add(i.banner?.campaignId, i.section));
    } else {
      const link = {
        actionType: HomeActionType.COLLECTION,
        actionTargetId: { in: ids },
      };
      const [sections, items] = await Promise.all([
        this.prisma.homeSection.findMany({
          where: {
            version,
            OR: [
              { collectionId: { in: ids } },
              { campaign: { collectionId: { in: ids } } },
            ],
          },
          select: {
            collectionId: true,
            campaign: { select: { collectionId: true } },
            ...SECTION.select,
          },
        }),
        this.prisma.homeSectionItem.findMany({
          where: {
            section: { version },
            OR: [{ collectionId: { in: ids } }, link, { banner: link }],
          },
          select: {
            collectionId: true,
            actionTargetId: true,
            banner: { select: { actionTargetId: true } },
            section: SECTION,
          },
        }),
      ]);
      for (const s of sections) {
        add(s.collectionId, s);
        add(s.campaign?.collectionId, s);
      }
      for (const i of items) {
        add(i.collectionId, i.section);
        add(i.actionTargetId, i.section);
        add(i.banner?.actionTargetId, i.section);
      }
    }
    return usages;
  }

  /** Any of these is on a homepage shoppers see now. */
  async live(kind: UsageKind, ids: string[]): Promise<Set<string>> {
    const usages = await this.of(kind, ids);
    return new Set(
      ids.filter((id) => usages.get(id)?.some((u) => u.state === 'LIVE')),
    );
  }

  private async liveIds(): Promise<string[]> {
    const versions = await Promise.all(
      Object.values(HomePlatform).map((p) => this.versions.live(p)),
    );
    return versions.flatMap((v) => (v ? [v.id] : []));
  }
}
