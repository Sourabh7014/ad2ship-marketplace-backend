import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { UserShoppingModule } from '../user/shopping/shopping.module';
import { HomeCache } from './home-cache';
import { HomeContentService } from './home-content.service';
import { HomeLinkService } from './home-link.service';
import { HomeMediaService } from './home-media.service';
import { HomeVersionService } from './home-version.service';
import { PopularityService } from './popularity.service';

/**
 * Homepages, shared by the app, the website and the admin panel: reading versions, turning their
 * sections into live content, pictures, the cache and the "trending" scores. It has no routes:
 * shoppers use modules/user/home, admins modules/admin/homepage.
 */
@Module({
  imports: [ScheduleModule.forRoot(), UserShoppingModule],
  providers: [
    HomeCache,
    HomeContentService,
    HomeLinkService,
    HomeMediaService,
    HomeVersionService,
    PopularityService,
  ],
  exports: [
    HomeCache,
    HomeContentService,
    HomeLinkService,
    HomeMediaService,
    HomeVersionService,
  ],
})
export class HomepageModule {}
