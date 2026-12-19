/// <reference types="jest" />

import { HomeActionType, HomeSlot, Prisma } from '@prisma/client';
import {
  actionColumns,
  actionInput,
  actionProblems,
  actionView,
  allowedLinkHosts,
  isAllowedUrl,
} from './actions';
import { CategoryTree } from './category-tree';
import { NEW_ARRIVALS, collectionPick, pinnedThen } from './collection-sql';
import { isCampaignOn, nextChange, tabScope } from './content-rules';
import { HomeCache } from './home-cache';
import { NOT_ONLY_SAME_DAY } from '@/modules/checkout/coupon-offer';
import { HomeContentService } from './home-content.service';
import { HomeLinkService } from './home-link.service';
import { homeSql } from './home-sql';
import { imageSize } from './image-size';
import { budgetLabel } from './page-builder';
import {
  SECTION_RULES,
  countProblems,
  itemProblems,
  sectionSettingProblems,
} from './section-rules';

/* eslint-disable @typescript-eslint/no-explicit-any */

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-15T10:00:00Z');
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000);
const fields = (problems: { field: string }[]) => problems.map((p) => p.field);

describe('section rules', () => {
  it('names every field that is missing or not used', () => {
    expect(fields(itemProblems('BANNER_SLIDER', { title: 'x' }))).toEqual([
      'title',
      'bannerId',
    ]);
    expect(itemProblems('BANNER_SLIDER', { bannerId: uid(1) })).toEqual([]);
    expect(
      fields(itemProblems('TRUST_STRIP', { icon: 'ROCKET', title: 'x' })),
    ).toEqual(['icon']);
  });

  it('a tile needs something to open, and a name when it has no category', () => {
    expect(fields(itemProblems('CATEGORY_NAV', {}))).toEqual([
      'categoryId',
      'title',
    ]);
    expect(itemProblems('CATEGORY_NAV', { categoryId: uid(1) })).toEqual([]);
    expect(
      itemProblems('CATEGORY_NAV', { title: 'Women', action: { type: 'x' } }),
    ).toEqual([]);
    expect(
      fields(
        itemProblems('CATEGORY_NAV', {
          categoryId: uid(1),
          collectionId: uid(2),
        }),
      ),
    ).toEqual(['collectionId']);
  });

  it('the hero has five places; the occasion grid mixes tiles and a banner', () => {
    expect(
      fields(itemProblems('HERO_WITH_SIDE_BANNERS', { bannerId: uid(1) })),
    ).toEqual(['slot']);
    expect(
      itemProblems('OCCASION_GRID', { slot: 'SIDE', bannerId: uid(1) }),
    ).toEqual([]);
    expect(
      itemProblems('OCCASION_GRID', { slot: 'MAIN', collectionId: uid(1) }),
    ).toEqual([]);
  });

  it('knows the themes of each component', () => {
    const group = { title: 'x', collectionId: uid(1) };
    expect(
      itemProblems('COLLECTION_GROUPS', { ...group, theme: 'sky' }),
    ).toEqual([]);
    expect(
      fields(itemProblems('COLLECTION_GROUPS', { ...group, theme: 'maroon' })),
    ).toEqual(['theme']);
  });

  it('counts what is needed to publish', () => {
    const items = (n: number, slot: HomeSlot | null = null) =>
      Array.from({ length: n }, () => ({ slot }));
    const budget = { type: 'BUDGET_GRID', source: 'MANUAL' } as const;
    // The app draws exactly four price cards.
    expect(countProblems('APP', { ...budget, items: items(3) })).toEqual([
      'it needs exactly 4 items and has 3',
    ]);
    expect(countProblems('APP', { ...budget, items: items(4) })).toEqual([]);
    expect(countProblems('WEB', { ...budget, items: items(5) })).toEqual([]);

    const hero = { type: 'HERO_WITH_SIDE_BANNERS', source: 'MANUAL' } as const;
    expect(
      countProblems('WEB', { ...hero, items: items(2, 'MAIN') }),
    ).toHaveLength(4);
    expect(countProblems('APP', { ...hero, items: [] })).toEqual([
      'it cannot be used on this platform',
    ]);
    expect(
      countProblems('APP', {
        type: 'PRODUCT_CAROUSEL',
        source: 'NEW_ARRIVALS',
        items: items(1),
      }),
    ).toEqual(['it chooses its own content, so it cannot have items']);
  });

  it('checks the settings of a section', () => {
    const base = {
      type: 'PRODUCT_CAROUSEL',
      source: 'NEW_ARRIVALS',
      fillSource: null,
      tabId: null,
      collectionId: null,
      campaignId: null,
      itemLimit: null,
      startsAt: null,
      endsAt: null,
    } as const;
    const check = (over: object, platform: 'APP' | 'WEB' = 'APP') =>
      fields(sectionSettingProblems(platform, { ...base, ...over } as never));
    expect(check({})).toEqual([]);
    expect(check({ source: 'COLLECTION' })).toEqual(['collectionId']);
    expect(check({ source: 'HYBRID' })).toEqual(['fillSource']);
    expect(check({ source: 'HYBRID', fillSource: 'CAMPAIGN' })).toEqual([
      'fillSource',
    ]);
    expect(check({ itemLimit: 50 })).toEqual(['itemLimit']);
    expect(check({ tabId: uid(1) }, 'WEB')).toEqual(['tabId']);
    expect(check({ startsAt: hours(2), endsAt: hours(1) })).toEqual(['endsAt']);
    expect(check({ type: 'TRUST_STRIP', source: 'MANUAL' })).toEqual(['type']);
  });

  it('every type can be used somewhere and has a default source', () => {
    for (const rule of Object.values(SECTION_RULES)) {
      expect(Object.keys(rule.platforms).length).toBeGreaterThan(0);
      expect(rule.sources.length).toBeGreaterThan(0);
    }
  });
});

describe('links', () => {
  it('opens only https pages of approved websites', () => {
    const hosts = allowedLinkHosts({
      HOME_LINK_HOSTS: ' brand.example.com, ',
      MARKETPLACE_URL: 'https://shop.example.com/',
    });
    expect(hosts).toEqual(['brand.example.com', 'shop.example.com']);
    expect(isAllowedUrl('https://brand.example.com/sale', hosts)).toBe(true);
    expect(isAllowedUrl('https://m.brand.example.com', hosts)).toBe(true);
    for (const bad of [
      'http://brand.example.com',
      'https://brand.example.com.evil.org',
      'https://notbrand.example.com',
      'https://user:pw@brand.example.com',
      'javascript:alert(1)',
      'nonsense',
    ])
      expect(isAllowedUrl(bad, hosts)).toBe(false);
    expect(isAllowedUrl('https://example.com', [])).toBe(false);
  });

  it('asks for what each type needs', () => {
    expect(fields(actionProblems({ type: 'CATEGORY' }))).toEqual([
      'action.targetId',
    ]);
    expect(fields(actionProblems({ type: 'HOME_SECTION' }))).toEqual([
      'action.sectionKey',
    ]);
    expect(
      fields(actionProblems({ type: 'SEARCH', filters: { gender: [] } })),
    ).toEqual(['action.filters']);
  });

  it('stores only what its type uses', () => {
    const row = actionColumns({
      type: HomeActionType.PRODUCT,
      targetId: uid(1),
      url: 'https://x',
      filters: { q: 'x' },
    });
    expect(row).toMatchObject({ actionTargetId: uid(1), actionValue: null });
    expect(row.actionFilters).toBe(Prisma.DbNull);
    expect(
      actionInput({
        actionType: 'SEARCH',
        actionTargetId: null,
        actionValue: null,
        actionFilters: { q: 'kurta' },
      }),
    ).toMatchObject({ type: 'SEARCH', filters: { q: 'kurta' } });
  });

  it('a product list link can be passed to the product list as it is', () => {
    const target = { id: uid(1), slug: 'kurtas', title: 'Kurtas' };
    const tab = { gender: ['WOMEN', 'UNISEX'], categoryId: uid(9) };
    expect(
      actionView({ type: 'CATEGORY', filters: { maxPrice: 799 } }, target, tab)
        .filters,
    ).toEqual({
      maxPrice: 799,
      gender: ['WOMEN', 'UNISEX'],
      categoryId: uid(1),
    });
    // The link's own filter wins over the tab's.
    expect(
      actionView({ type: 'BRAND', filters: { gender: ['MEN'] } }, target, tab)
        .filters,
    ).toEqual({ gender: ['MEN'], categoryId: uid(9), brandId: [uid(1)] });
    expect(actionView({ type: 'PRODUCT' }, target, tab).filters).toBeNull();
  });
});

const category = (id: number, path: string, isActive = true) => ({
  id: uid(id),
  path,
  name: path.split('/').at(-1)!,
  slug: path.split('/').at(-1)!,
  isActive,
});
const tree = new CategoryTree([
  category(1, 'apparel'),
  category(2, 'apparel/topwear'),
  category(3, 'apparel/topwear/tshirts'),
  category(4, 'apparel-extra'),
  category(5, 'footwear', false),
  category(6, 'footwear/shoes'),
]);

describe('categories and tabs', () => {
  it('includes everything below a category, but not a name that only starts alike', () => {
    expect(tree.subtree([uid(1)])).toEqual([uid(1), uid(2), uid(3)]);
  });

  it('hides a category whose parent is off', () => {
    expect(tree.get(uid(6))).toBeNull();
    expect(tree.subtree([uid(5), uid(6)])).toEqual([]);
  });

  it('shows the way to a category', () => {
    expect(tree.all().find((c) => c.id === uid(3))?.trail).toBe(
      'apparel › topwear › tshirts',
    );
  });

  it('a tab is a filter; one that is mapped to nothing shows nothing', () => {
    const tab = (over: object) =>
      ({ key: 'X', genders: [], categories: [], ...over }) as never;
    expect(tabScope(null, tree).empty).toBe(false);
    expect(tabScope(tab({ key: 'ALL' }), tree).conditions).toEqual([]);
    expect(tabScope(tab({}), tree).empty).toBe(true);
    const women = tabScope(tab({ genders: ['WOMEN'] }), tree);
    expect(women).toMatchObject({
      empty: false,
      filters: { gender: ['WOMEN'] },
    });
  });
});

describe('collections', () => {
  const items = [{ productId: uid(1) }, { productId: uid(2) }];

  it('keeps the chosen order, then follows the rule', () => {
    const pick = collectionPick(
      {
        type: 'HYBRID',
        items,
        sort: 'PRICE_ASC',
        rule: { categoryIds: [uid(2)], attributes: { occasion: ['Party'] } },
      },
      tree,
    );
    expect(pick.order.sql).toMatch(
      /^array_position\(.*\) NULLS LAST, best\.selling_price ASC/,
    );
    expect(pick.where.values).toEqual(
      expect.arrayContaining([
        [uid(1), uid(2)],
        [uid(2), uid(3)],
        'occasion',
        ['Party'],
      ]),
    );
  });

  it('never puts an admin value into the SQL text', () => {
    const evil = "x'); DROP TABLE users; --";
    const pick = collectionPick(
      {
        type: 'RULE',
        items: [],
        sort: evil,
        rule: { attributes: { [evil]: [evil] } },
      },
      tree,
    );
    const sql = homeSql([
      {
        kind: 'LIST',
        ref: evil,
        where: { terms: [], extra: [pick.where] },
        order: pick.order,
        limit: 10,
      },
    ]);
    expect(sql.sql).not.toContain('DROP TABLE');
  });

  it('without pins a hybrid list is just the rest', () => {
    expect(pinnedThen([], NEW_ARRIVALS)).toBe(NEW_ARRIVALS);
  });
});

describe('campaigns', () => {
  const campaign = {
    isActive: true,
    startsAt: hours(-1),
    endsAt: hours(1),
    deliveryTypes: [] as ('STANDARD' | 'SAME_DAY')[],
  };

  it('runs between its dates, for its delivery types', () => {
    const on = (over: object, now = NOW) =>
      isCampaignOn(
        { ...campaign, ...over },
        { now, delivery: { type: 'SAME_DAY' } },
      );
    expect(on({})).toBe(true);
    expect(on({}, hours(1))).toBe(false); // over at the very moment it ends
    expect(on({}, hours(-2))).toBe(false);
    expect(on({ isActive: false })).toBe(false);
    expect(on({ deliveryTypes: ['STANDARD'] })).toBe(false);
    expect(on({ collection: { isActive: false } })).toBe(false);
  });

  it('a page is rebuilt when the next thing on it starts or ends', () => {
    const section = {
      startsAt: hours(-3),
      endsAt: null,
      campaign: null,
      items: [
        {
          banner: { startsAt: hours(4), endsAt: hours(9), campaign: null },
        },
      ],
    };
    expect(nextChange([section as never], [], NOW)).toEqual(hours(4));
    expect(nextChange([section as never], [campaign as never], NOW)).toEqual(
      hours(1),
    );
    expect(nextChange([], [], NOW)).toBeNull();
  });
});

describe('texts and pictures', () => {
  it('labels price ranges', () => {
    expect(budgetLabel(null, 499)).toBe('Under ₹499');
    expect(budgetLabel(499, 999)).toBe('₹499 – ₹999');
    expect(budgetLabel(2999, null)).toBe('Above ₹2,999');
  });

  it('reads the size of PNG, JPEG and WebP files', () => {
    const png = Buffer.alloc(33);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(1236, 16);
    png.writeUInt32BE(750, 20);
    expect(imageSize(png)).toEqual({ width: 1236, height: 750 });

    // SOI, a 4-byte APP0 segment, then the frame header.
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
      0x08, 0x02, 0xee, 0x04, 0xd4, 0x03,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 1236, height: 750 });

    const webp = Buffer.alloc(30);
    webp.write('RIFF', 0, 'latin1');
    webp.write('WEBPVP8X', 8, 'latin1');
    webp.writeUIntLE(1235, 24, 3);
    webp.writeUIntLE(749, 27, 3);
    expect(imageSize(webp)).toEqual({ width: 1236, height: 750 });
  });

  it('refuses a damaged file', () => {
    expect(imageSize(Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();
    expect(imageSize(Buffer.alloc(4))).toBeNull();
  });
});

describe('HomeCache', () => {
  let clock = 0;
  const now = () => clock;
  const load = (value: string, ttlMs = 1000) =>
    jest.fn().mockResolvedValue({ value, ttlMs });

  beforeEach(() => {
    clock = 1_000_000;
  });

  it('loads once for everyone who asks at the same time', async () => {
    const cache = new HomeCache();
    const once = load('a');
    await expect(
      Promise.all([1, 2, 3].map(() => cache.get('k', once, now))),
    ).resolves.toEqual(['a', 'a', 'a']);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('loads again when it is too old', async () => {
    const cache = new HomeCache();
    await cache.get('k', load('a'), now);
    clock += 999;
    expect(await cache.get('k', load('b'), now)).toBe('a');
    clock += 1;
    expect(await cache.get('k', load('b'), now)).toBe('b');
  });

  it('serves the last page for a while when a reload fails', async () => {
    const cache = new HomeCache();
    jest.spyOn((cache as any).logger, 'warn').mockImplementation();
    const broken = jest.fn().mockRejectedValue(new Error('database is down'));
    await expect(cache.get('k', broken, now)).rejects.toThrow('database');
    await cache.get('k', load('a'), now);
    clock += 60_000;
    expect(await cache.get('k', broken, now)).toBe('a');
    clock += 5 * 60_000;
    await expect(cache.get('k', broken, now)).rejects.toThrow('database');
  });
});

describe('HomeContentService', () => {
  const section = (over: object) => ({
    id: uid(1),
    key: 'new',
    type: 'PRODUCT_CAROUSEL',
    source: 'NEW_ARRIVALS',
    fillSource: null,
    title: 'New arrivals',
    subtitle: null,
    tabId: null,
    deliveryType: null,
    isVisible: true,
    startsAt: null,
    endsAt: null,
    itemLimit: null,
    sortOrder: 0,
    collection: null,
    campaign: null,
    items: [],
    ...over,
  });
  const card = (id: string, inStock = true) => ({ id, inStock });
  const context = (over: object = {}) =>
    ({
      platform: 'APP',
      now: NOW,
      tab: null,
      delivery: {
        type: 'STANDARD',
        status: 'UNKNOWN',
        reason: 'PINCODE_REQUIRED',
        promiseBy: null,
        nodeIds: null,
      },
      ...over,
    }) as never;
  const listRow = (ref: string, id: string, pos: number) => ({
    ref,
    id,
    pos,
    count: null,
    min_price: null,
    max_discount: null,
    sample: null,
  });

  function setup(sameDay: { isEnabled: boolean } | null = null) {
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      deliverySetting: { findUnique: jest.fn().mockResolvedValue(sameDay) },
      category: { findMany: jest.fn().mockResolvedValue([]) },
      campaign: { findMany: jest.fn().mockResolvedValue([]) },
      productMedia: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const products = { tiles: jest.fn().mockResolvedValue([]) };
    const links = new HomeLinkService(db as never);
    const service = new HomeContentService(
      db as never,
      links,
      products as never,
    );
    jest.spyOn((service as any).logger, 'error').mockImplementation();
    return { db, links, products, service };
  }

  it('asks the database once however many rails there are', async () => {
    const { db, products, service } = setup();
    db.$queryRaw.mockResolvedValue([
      listRow(uid(2), uid(12), 1),
      listRow(uid(1), uid(12), 2),
      listRow(uid(1), uid(11), 1),
    ]);
    products.tiles.mockResolvedValue([card(uid(11)), card(uid(12))]);
    const home = await service.build(
      [section({}), section({ id: uid(2), key: 'two' })] as never,
      context(),
    );
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    // Both rails share one batch of cards, without repeats.
    expect(products.tiles).toHaveBeenCalledTimes(1);
    expect([...products.tiles.mock.calls[0][0]].sort()).toEqual([
      uid(11),
      uid(12),
    ]);
    expect(
      home.sections.map((s) => s.items?.map((i) => (i as any).id)),
    ).toEqual([[uid(11), uid(12)], [uid(12)]]);
  });

  it('leaves out a product that sold out a moment ago, and an empty section', async () => {
    const { db, products, service } = setup();
    db.$queryRaw.mockResolvedValue([listRow(uid(1), uid(11), 1)]);
    products.tiles.mockResolvedValue([card(uid(11), false)]);
    const home = await service.build([section({})] as never, context());
    expect(home.sections).toEqual([]);
    expect(home.issues[0].sectionKey).toBe('new');
  });

  it('a failing section costs only itself', async () => {
    const { db, products, service } = setup();
    db.$queryRaw
      .mockRejectedValueOnce(new Error('bad rule'))
      .mockRejectedValueOnce(new Error('bad rule'))
      .mockResolvedValueOnce([listRow(uid(2), uid(12), 1)]);
    products.tiles.mockResolvedValue([card(uid(12))]);
    const home = await service.build(
      [section({}), section({ id: uid(2), key: 'two' })] as never,
      context(),
    );
    expect(home.sections.map((s) => s.key)).toEqual(['two']);
  });

  it('does not hide a database that is down', async () => {
    const { db, service } = setup();
    db.$queryRaw.mockRejectedValue(new Error('connection refused'));
    await expect(
      service.build([section({})] as never, context()),
    ).rejects.toThrow('connection refused');
  });

  it('skips sections that are hidden, over, for another tab or another delivery', async () => {
    const { db, service } = setup();
    const home = await service.build(
      [
        section({ isVisible: false }),
        section({ endsAt: hours(-1) }),
        section({ startsAt: hours(1) }),
        section({ tabId: uid(5) }),
        section({ deliveryType: 'SAME_DAY' }),
        section({ source: 'CAMPAIGN' }),
      ] as never,
      context(),
    );
    expect(home.sections).toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(home.nextChange).toEqual(hours(1));
  });

  it('leaves out coupons for same-day alone while that is switched off', async () => {
    for (const isEnabled of [true, false]) {
      const { links, service } = setup({ isEnabled });
      const load = jest.spyOn(links, 'load');
      await service.build([section({})] as never, context());
      expect(load.mock.calls[0][2]).toBe(isEnabled);
    }
    const coupon = { findMany: jest.fn().mockResolvedValue([]) };
    const links = new HomeLinkService({ coupon } as never);
    const strip = [{ type: 'COUPON', targetId: uid(9) }] as never;
    await links.load(strip, {} as never, false);
    await links.load(strip, {} as never);
    expect(coupon.findMany.mock.calls.map(([q]) => q.where.AND)).toEqual([
      [NOT_ONLY_SAME_DAY],
      undefined,
    ]);
  });

  it('shows no products when no warehouse can deliver today', async () => {
    const { db, service } = setup();
    const delivery = { type: 'SAME_DAY', status: 'UNAVAILABLE', nodeIds: [] };
    const home = await service.build(
      [section({})] as never,
      context({ delivery }),
    );
    expect(home.sections).toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('coupon strip', () => {
  const problems = (item: object) =>
    itemProblems('COUPON_STRIP', item).map((p) => p.field);
  const id = '00000000-0000-7000-8000-000000000099';

  it('takes coupons only, with texts of its own', () => {
    expect(
      problems({ action: { type: 'COUPON', targetId: id }, title: 'For you' }),
    ).toEqual([]);
    expect(problems({ action: { type: 'CATEGORY', targetId: id } })).toEqual([
      'action.type',
    ]);
    expect(problems({ title: 'Only text' })).toEqual(['action']);
    expect(
      problems({ action: { type: 'COUPON', targetId: id }, productId: id }),
    ).toEqual(['productId']);
  });

  it('gives shoppers the code of the link, and other links none', () => {
    const coupon = { id, code: 'SAVE100', title: '₹100 off' };
    const link = { type: 'COUPON' as const, targetId: id };
    expect(
      actionView(link, {
        id,
        slug: null,
        title: coupon.title,
        coupon: coupon as never,
      }),
    ).toMatchObject({ type: 'COUPON', targetId: id, couponCode: 'SAVE100' });
    expect(
      actionView({ type: 'SEARCH', filters: { q: 'kurta' } }, null).couponCode,
    ).toBeNull();
  });
});
