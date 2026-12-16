import { Module } from '@nestjs/common';
import { HomepageModule } from '@/modules/homepage/homepage.module';
import { UserShoppingModule } from '../shopping/shopping.module';
import {
  UserCollectionsController,
  UserHomeController,
} from './home.controller';
import { UserHomeService } from './home.service';

/** Homepages for shoppers: /user/home/app, /user/home/web, "see all" and collections. */
@Module({
  imports: [HomepageModule, UserShoppingModule],
  controllers: [UserHomeController, UserCollectionsController],
  providers: [UserHomeService],
})
export class UserHomeModule {}
