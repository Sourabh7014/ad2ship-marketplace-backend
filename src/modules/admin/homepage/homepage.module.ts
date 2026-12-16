import { Module } from '@nestjs/common';
import { HomepageModule } from '@/modules/homepage/homepage.module';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import {
  AdminBannersController,
  AdminCampaignsController,
  AdminCollectionsController,
} from './home-library.controller';
import { HomeLibraryService } from './home-library.service';
import { HomeRefsService } from './home-refs.service';
import { HomeSettingsService } from './home-settings.service';
import { HomeUsageService } from './home-usage.service';
import { AdminHomepagesController } from './homepages.controller';
import { AdminHomepagesService } from './homepages.service';

/** Homepage management: /admin/homepages, /admin/banners, /admin/collections, /admin/campaigns. */
@Module({
  imports: [AdminAuthModule, AdminAuditModule, HomepageModule],
  controllers: [
    AdminHomepagesController,
    AdminBannersController,
    AdminCollectionsController,
    AdminCampaignsController,
  ],
  providers: [
    AdminHomepagesService,
    HomeLibraryService,
    HomeRefsService,
    HomeSettingsService,
    HomeUsageService,
  ],
})
export class AdminHomepageModule {}
