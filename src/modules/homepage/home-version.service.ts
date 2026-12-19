import { Injectable } from '@nestjs/common';
import { DeliveryType, HomePlatform } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import {
  NEWEST_RELEASE,
  SectionContent,
  TAB_INCLUDE,
  TabRow,
  VERSION_CONTENT,
  VersionContent,
  releasedWhere,
} from './home.query';

export interface LiveVersion {
  id: string;
  number: number;
}

/** Reads of homepage versions and the content they share, for shoppers and the admin panel. */
@Injectable()
export class HomeVersionService {
  constructor(private readonly prisma: PrismaService) {}

  /** The version shoppers see at `now`; a schedule takes over by itself when its time comes. */
  live(platform: HomePlatform, now = new Date()): Promise<LiveVersion | null> {
    return this.prisma.homePageVersion.findFirst({
      where: { platform, ...releasedWhere(now) },
      orderBy: NEWEST_RELEASE,
      select: { id: true, number: true },
    });
  }

  content(id: string): Promise<VersionContent | null> {
    return this.prisma.homePageVersion.findUnique({
      where: { id },
      include: VERSION_CONTENT,
    });
  }

  async sections(id: string): Promise<SectionContent[]> {
    return (await this.content(id))?.sections ?? [];
  }

  /** The app's tabs that are on, in order. */
  tabs(): Promise<TabRow[]> {
    return this.prisma.homeTab.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      include: TAB_INCLUDE,
    });
  }

  deliverySetting(deliveryType: DeliveryType) {
    return this.prisma.deliverySetting.findUnique({ where: { deliveryType } });
  }

  /**
   * Changes whenever something shared by homepages changes (banners, collections, campaigns,
   * tabs, delivery settings), so cached pages of every instance are dropped at once. Sums instead
   * of the newest date: a deleted row or a clock that runs ahead changes them too.
   */
  async sharedStamp(): Promise<string> {
    const [{ stamp }] = await this.prisma.$queryRaw<{ stamp: string }[]>`
      SELECT concat_ws('-',
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM updated_at)), 0) FROM banners),
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM updated_at)), 0) FROM collections),
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM updated_at)), 0) FROM campaigns),
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM updated_at)), 0) FROM home_tabs),
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM updated_at)), 0) FROM delivery_settings)
      ) AS stamp`;
    return stamp;
  }
}
