import { Module } from '@nestjs/common';
import { UserShoppingModule } from '../shopping/shopping.module';
import { UserSearchController } from './search.controller';
import { UserSearchService } from './search.service';

/**
 * Search box and filter panel of the shop (/user/search/suggestions, /user/search/filters).
 * The product list and page live in the shopping module (/user/products); its UserProductService
 * lists the suggested products and resolves categoryId the same way the list does.
 */
@Module({
  imports: [UserShoppingModule],
  controllers: [UserSearchController],
  providers: [UserSearchService],
})
export class UserSearchModule {}
