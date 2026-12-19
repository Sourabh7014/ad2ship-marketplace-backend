/// <reference types="jest" />

import { Gender, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AppError } from '@/common/messages/app-error';
import type { PrismaService } from '@/database/prisma.service';
import { ProductListQueryDto } from '../shopping/dto/shopping.dto';
import { parseSearchText } from '../shopping/product-search';
import type { UserProductService } from '../shopping/product.service';
import { SuggestionQueryDto } from './dto/search.dto';
import {
  FacetRow,
  PickedNames,
  SuggestionRow,
  buildFilters,
  buildSuggestions,
  suggestionLabel,
} from './search-view';
import { ProductFiltersResource } from './search.resource';
import { facetSql, suggestionSql } from './search.sql';
import { UserSearchService } from './search.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NIKE = uid(1);
const PUMA = uid(2);
const GONE_BRAND = uid(3);
const JEANS = uid(10);
const SHIRTS = uid(11);

const row = (
  facet: string,
  value: string | null,
  count: number,
  label: string | null = null,
  extra: FacetRow['extra'] = null,
): FacetRow => ({ facet, value, label, count, extra });

const NO_NAMES: PickedNames = { brands: new Map(), categories: new Map() };

const ROWS: FacetRow[] = [
  row('category', SHIRTS, 4, 'Shirts'),
  row('category', JEANS, 9, 'Jeans'),
  row('gender', 'WOMEN', 3),
  row('gender', 'MEN', 7),
  row('brand', PUMA, 2, 'Puma'),
  row('brand', NIKE, 8, 'Nike'),
  row('size', 'XL', 1, 'XL', 4),
  row('size', 'M', 6, 'M', 2),
  row('size', 'UK8', 2, 'UK 8', 10),
  row('colour', 'navy blue', 3, 'Navy Blue'),
  row('colour', 'black', 5, 'Black'),
  row('discount', '10', 6),
  row('discount', '20', 2),
  row('discount', '30', 0),
  row('price_min', null, 10, null, new Prisma.Decimal('499.50')),
  row('price_max', null, 10, null, new Prisma.Decimal('2999')),
  row('total', null, 10),
];

const group = (view: ReturnType<typeof buildFilters>, param: string) =>
  view.filters.find((g) => g.param === param)!;

describe('buildFilters', () => {
  it('lists each group in panel order, options by count, with the price range', () => {
    const view = buildFilters(ROWS, {}, NO_NAMES);
    expect(view.total).toBe(10);
    expect(view.price).toEqual({ min: 499.5, max: 2999 });
    expect(view.filters.map((g) => g.param)).toEqual([
      'categoryId',
      'gender',
      'brandId',
      'size',
      'colour',
      'minDiscount',
    ]);
    expect(group(view, 'brandId')).toEqual({
      param: 'brandId',
      label: 'Brand',
      multiple: true,
      options: [
        { value: NIKE, label: 'Nike', count: 8, selected: false },
        { value: PUMA, label: 'Puma', count: 2, selected: false },
      ],
    });
    expect(group(view, 'categoryId').multiple).toBe(false);
    expect(group(view, 'categoryId').options.map((o) => o.label)).toEqual([
      'Jeans',
      'Shirts',
    ]);
  });

  it('orders genders as the enum, sizes by size order, and labels them', () => {
    const view = buildFilters(ROWS, {}, NO_NAMES);
    expect(
      group(view, 'gender').options.map((o) => [o.value, o.label]),
    ).toEqual([
      ['MEN', 'Men'],
      ['WOMEN', 'Women'],
    ]);
    // Sizes and colours are sent back as their label.
    expect(group(view, 'size').options.map((o) => o.value)).toEqual([
      'M',
      'XL',
      'UK 8',
    ]);
    expect(group(view, 'colour').options.map((o) => o.value)).toEqual([
      'Black',
      'Navy Blue',
    ]);
  });

  it('offers only discounts that match something', () => {
    const view = buildFilters(ROWS, {}, NO_NAMES);
    expect(group(view, 'minDiscount').options).toEqual([
      { value: '10', label: '10% and above', count: 6, selected: false },
      { value: '20', label: '20% and above', count: 2, selected: false },
    ]);
  });

  it('marks picked options, comparing sizes and colours loosely', () => {
    const view = buildFilters(
      ROWS,
      {
        categoryId: JEANS,
        genders: [Gender.MEN],
        brandIds: [PUMA],
        sizes: ['uk-8'],
        colours: ['NAVY BLUE'],
        minDiscount: 20,
      },
      NO_NAMES,
    );
    const picked = (param: string) =>
      group(view, param)
        .options.filter((o) => o.selected)
        .map((o) => o.label);
    expect(picked('categoryId')).toEqual(['Jeans']);
    expect(picked('gender')).toEqual(['Men']);
    expect(picked('brandId')).toEqual(['Puma']);
    expect(picked('size')).toEqual(['UK 8']);
    expect(picked('colour')).toEqual(['Navy Blue']);
    expect(picked('minDiscount')).toEqual(['20% and above']);
  });

  it('keeps a picked option that matches nothing any more, with count 0', () => {
    const view = buildFilters(
      ROWS,
      { brandIds: [NIKE, GONE_BRAND], sizes: ['XXL'], minDiscount: 30 },
      { brands: new Map([[GONE_BRAND, 'Levis']]), categories: new Map() },
    );
    expect(group(view, 'brandId').options.at(-1)).toEqual({
      value: GONE_BRAND,
      label: 'Levis',
      count: 0,
      selected: true,
    });
    expect(group(view, 'size').options.at(-1)).toEqual({
      value: 'XXL',
      label: 'XXL',
      count: 0,
      selected: true,
    });
    expect(group(view, 'minDiscount').options.at(-1)).toMatchObject({
      value: '30',
      count: 0,
      selected: true,
    });
  });

  it('has no price range and no groups when nothing matches', () => {
    const view = buildFilters(
      [
        row('price_min', null, 0),
        row('price_max', null, 0),
        row('total', null, 0),
      ],
      {},
      NO_NAMES,
    );
    expect(view).toEqual({ total: 0, price: null, filters: [] });
  });

  it('has no price range when the products found have no price (none on sale)', () => {
    const view = buildFilters(
      [
        row('category', JEANS, 3, 'Jeans'),
        row('price_min', null, 3, null, null),
        row('price_max', null, 3, null, null),
        row('total', null, 3),
      ],
      {},
      NO_NAMES,
    );
    expect(view.total).toBe(3);
    expect(view.price).toBeNull();
    expect(view.filters.map((g) => g.param)).toEqual(['categoryId']);
  });

  it('survives the resource', () => {
    const out = ProductFiltersResource.transform(
      buildFilters(ROWS, {}, NO_NAMES),
    );
    expect(out.price).toEqual({ min: 499.5, max: 2999 });
    expect(out.filters[0].options[0]).toEqual({
      value: JEANS,
      label: 'Jeans',
      count: 9,
      selected: false,
    });
  });
});

describe('suggestions view', () => {
  it('labels product types by gender', () => {
    expect(suggestionLabel('Jeans', Gender.MEN)).toBe('Jeans for Men');
    expect(suggestionLabel('Caps', Gender.UNISEX)).toBe('Unisex Caps');
    expect(suggestionLabel('Caps', null)).toBe('Caps');
  });

  it('splits rows into product types and brands', () => {
    const rows: SuggestionRow[] = [
      {
        kind: 'category',
        id: JEANS,
        name: 'Jeans',
        gender: Gender.WOMEN,
        count: 4,
      },
      { kind: 'brand', id: NIKE, name: 'Nike', gender: null, count: 8 },
    ];
    expect(buildSuggestions('jea', rows, [])).toEqual({
      query: 'jea',
      categories: [
        {
          id: JEANS,
          name: 'Jeans',
          gender: Gender.WOMEN,
          label: 'Jeans for Women',
          count: 4,
        },
      ],
      brands: [{ id: NIKE, name: 'Nike', count: 8 }],
      products: [],
    });
  });
});

describe('search SQL', () => {
  it('sends every request value as a parameter, never as SQL text', () => {
    const evil = "x'); DROP TABLE users; --";
    const sql = facetSql({
      terms: parseSearchText(evil).terms,
      brandIds: [NIKE],
      colours: [evil],
      sizes: [evil],
    });
    expect(sql.sql).not.toContain('DROP TABLE');
    expect(sql.values).toContainEqual([evil.trim().toLowerCase()]);
  });

  it('lets each group ignore its own filter', () => {
    const sql = facetSql({ terms: [], brandIds: [NIKE] });
    const brandFilters = sql.values.filter(
      (v) => Array.isArray(v) && v[0] === NIKE,
    );
    // Every part of the query (groups, price range, total) applies the brand filter, except
    // the Brand group itself.
    const parts = sql.sql.split('UNION ALL').length;
    expect(parts).toBe(9);
    expect(brandFilters).toHaveLength(parts - 1);
  });

  it('suggests no brands for gender words alone', () => {
    const sql = suggestionSql(parseSearchText('men'));
    expect(sql.sql).toContain('AND FALSE');
    expect(sql.sql).not.toContain('ILIKE');
    expect(sql.values).toContainEqual([Gender.MEN, Gender.UNISEX]);
  });

  it('matches names with the search patterns and prefers names starting with a word', () => {
    const sql = suggestionSql(parseSearchText('jea'));
    expect(sql.values).toContainEqual(['%jea%']);
    expect(sql.values).toContainEqual(['jea%']);
  });
});

describe('UserSearchService', () => {
  function setup(rows: FacetRow[] = ROWS) {
    const prisma: Record<string, any> = {
      $queryRaw: jest.fn().mockResolvedValue(rows),
      brand: { findMany: jest.fn().mockResolvedValue([]) },
      category: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const products = {
      categoryTree: jest.fn().mockResolvedValue([JEANS, SHIRTS]),
      list: jest.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const service = new UserSearchService(
      prisma as unknown as PrismaService,
      products as unknown as UserProductService,
    );
    return { prisma, products, service };
  }

  const query = (q: Partial<ProductListQueryDto>) =>
    Object.assign(new ProductListQueryDto(), q);

  it('rejects a price range whose minimum is above its maximum', async () => {
    const { service, prisma } = setup();
    await expect(
      service.filters(query({ minPrice: 900, maxPrice: 100 })),
    ).rejects.toMatchObject({ code: 'PRICE_RANGE_INVALID' } as AppError);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('scopes to the category tree like the list, and names only missing picks', async () => {
    const { service, prisma, products } = setup();
    prisma.brand.findMany.mockResolvedValue([
      { id: GONE_BRAND, name: 'Levis' },
    ]);
    const view = await service.filters(
      query({ categoryId: JEANS, brandId: [NIKE, GONE_BRAND] }),
    );
    expect(products.categoryTree).toHaveBeenCalledWith(JEANS);
    const sql = prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(sql.values).toContainEqual([JEANS, SHIRTS]);
    expect(prisma.brand.findMany).toHaveBeenCalledWith({
      where: { id: { in: [GONE_BRAND] } },
      select: { id: true, name: true },
    });
    expect(prisma.category.findUnique).not.toHaveBeenCalled(); // Jeans is in the rows
    expect(group(view, 'brandId').options.at(-1)?.label).toBe('Levis');
  });

  it('suggests product types, brands and the first five products', async () => {
    const { service, prisma, products } = setup();
    prisma.$queryRaw.mockResolvedValue([
      { kind: 'brand', id: NIKE, name: 'Nike', gender: null, count: 3 },
    ]);
    const view = await service.suggestions('nike');
    expect(products.list).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'nike', limit: 5 }),
    );
    expect(view.brands).toEqual([{ id: NIKE, name: 'Nike', count: 3 }]);
  });
});

describe('SuggestionQueryDto', () => {
  const check = async (q: unknown) =>
    validate(plainToInstance(SuggestionQueryDto, { q }));

  it('needs at least two characters', async () => {
    expect(await check('je')).toHaveLength(0);
    const [error] = await check(' j ');
    expect(Object.values(error.constraints ?? {})).toContain(
      'Search text must be at least 2 characters.',
    );
    expect(await check(undefined)).toHaveLength(1);
  });
});
