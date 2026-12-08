import { PaginationMeta } from './response-builder';

/**
 * Same paginate() as ad2ship-theme-backend (src/core/utils/paginate.ts): one count + one
 * page query, and a `meta` that ResponseBuilder.withPagination() takes as is.
 */

export interface PaginationParams {
  page?: number;
  per_page?: number;
}

export interface PaginationResult<T> {
  data: T[];
  meta: PaginationMeta;
}

/**
 * Pass the row type, since Prisma's generic findMany cannot be inferred through `include`:
 *   paginate<WarehouseWithSeller>(this.prisma.warehouse, { where, include }, { page, per_page })
 */
export async function paginate<T>(
  model: {
    findMany: (args: any) => PromiseLike<unknown[]>;
    count: (args?: any) => PromiseLike<number>;
  },
  params: {
    where?: any;
    orderBy?: any;
    include?: any;
    select?: any;
  } = {},
  pagination: PaginationParams = {},
): Promise<PaginationResult<T>> {
  const page = pagination.page && pagination.page > 0 ? pagination.page : 1;
  const per_page =
    pagination.per_page && pagination.per_page > 0 ? pagination.per_page : 10;

  const { where, orderBy, select, include } = params;
  const [total_items, data] = await Promise.all([
    model.count({ where }),
    model.findMany({
      where,
      select,
      include,
      orderBy,
      skip: (page - 1) * per_page,
      take: per_page,
    }),
  ]);

  return {
    data: data as T[],
    meta: {
      total_pages: Math.ceil(total_items / per_page),
      total_items,
      current_page: page,
      per_page,
    },
  };
}
