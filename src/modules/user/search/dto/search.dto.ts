import { TextField } from '@/common/validation/fields';

/**
 * ?q of GET /user/search/suggestions. GET /user/search/filters takes the query of
 * GET /user/products (ProductListQueryDto), so the app can send the list's query string as is.
 */
export class SuggestionQueryDto {
  @TextField('Search text', 100, { min: 2 })
  q!: string;
}
