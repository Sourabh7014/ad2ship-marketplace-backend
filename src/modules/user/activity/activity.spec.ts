/// <reference types="jest" />

import { CatalogStatus, DeliveryType, Gender } from '@prisma/client';
import {
  TRENDING_WEIGHTS,
  scoreSql,
} from '@/modules/homepage/popularity.service';
import { MAX_RECENT, ProductViewService } from './product-view.service';
import { RecommendationService, signalSql } from './recommendation.service';
import { ShopperGuard } from './shopper.guard';
import { MAX_TIMES, Signal, productIds, tasteOf, tasteOrder } from './taste';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Stands in for the check of the token, which needs Passport (an ES module Jest cannot load). */
const mockLogin = jest.fn();
jest.mock('../auth/guards/user-jwt-auth.guard', () => ({
  UserJwtAuthGuard: class {
    async canActivate() {
      return mockLogin();
    }
  },
}));

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-18T10:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const USER = uid(1);
const DEVICE = uid(2);
const guest = { userId: null, visitorId: DEVICE };
const customer = { userId: USER, visitorId: null };
const customerOnDevice = { userId: USER, visitorId: DEVICE };
const nobody = { userId: null, visitorId: null };

const JEANS = uid(10);
const SHIRTS = uid(11);
const BOTTOMWEAR = uid(20);
const TOPWEAR = uid(21);

const signal = (over: Partial<Signal> = {}): Signal => ({
  productId: uid(100),
  categoryId: JEANS,
  familyId: BOTTOMWEAR,
  brandId: uid(30),
  gender: Gender.MEN,
  kind: 'VIEW',
  times: 1,
  at: NOW,
  ...over,
});

const tile = (n: number, inStock = true) => ({ id: uid(n), inStock }) as any;
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (err) => err.code,
  );

describe('taste', () => {
  it('is null while nothing is known', () => {
    expect(tasteOf([], NOW)).toBeNull();
  });

  it('gives the strongest of each kind 1 and the others their part of it', () => {
    const taste = tasteOf(
      [
        signal({ kind: 'CART' }),
        signal({
          productId: uid(101),
          categoryId: SHIRTS,
          familyId: TOPWEAR,
          gender: Gender.WOMEN,
        }),
      ],
      NOW,
    )!;
    expect(taste.categories.get(JEANS)).toBe(1);
    expect(taste.categories.get(SHIRTS)).toBe(0.25);
    expect(taste.families.get(TOPWEAR)).toBe(0.25);
    expect(taste.genders.get(Gender.MEN)).toBe(1);
  });

  it('fades: two weeks count half', () => {
    const taste = tasteOf(
      [signal(), signal({ categoryId: SHIRTS, at: daysAgo(14) })],
      NOW,
    )!;
    expect(taste.categories.get(SHIRTS)).toBeCloseTo(0.5);
  });

  it('opening one page again and again stops counting', () => {
    const taste = tasteOf(
      [signal({ times: 500 }), signal({ categoryId: SHIRTS })],
      NOW,
    )!;
    expect(taste.categories.get(SHIRTS)).toBeCloseTo(1 / MAX_TIMES);
  });

  it('a unisex product says nothing about the gender, and fits every gender half', () => {
    expect(
      tasteOf([signal({ gender: Gender.UNISEX })], NOW)!.genders.size,
    ).toBe(0);
    expect(tasteOf([signal()], NOW)!.genders.get(Gender.UNISEX)).toBe(0.5);
  });

  it('works for a category without a parent and a clock that is ahead', () => {
    const taste = tasteOf([signal({ familyId: null, at: daysAgo(-1) })], NOW)!;
    expect(taste.families.size).toBe(0);
    expect(taste.categories.get(JEANS)).toBe(1);
  });

  it('seen: viewed or saved products, each once', () => {
    const signals = [
      signal(),
      signal({ kind: 'WISHLIST' }),
      signal({ productId: uid(102), kind: 'ORDER' }),
    ];
    expect(tasteOf(signals, NOW)!.seen).toEqual([uid(100)]);
    expect(productIds(signals, 'CART', 'ORDER')).toEqual([uid(102)]);
  });

  it('sends the likes as parameters, never as text in the SQL', () => {
    const sql = tasteOrder(tasteOf([signal()], NOW)!);
    expect(sql.sql).not.toContain(JEANS);
    expect(sql.values).toContainEqual([JEANS]);
  });
});

describe('signals', () => {
  it('a guest has views only; a customer also wishlist, cart and orders', () => {
    const forGuest = signalSql(guest);
    expect(forGuest.sql).toContain('visitor_id');
    expect(forGuest.sql).not.toContain('wishlist_items');
    const forCustomer = signalSql(customerOnDevice);
    expect(forCustomer.sql).not.toContain('visitor_id');
    for (const table of ['wishlist_items', 'cart_items', 'order_items'])
      expect(forCustomer.sql).toContain(table);
    expect(forCustomer.values).not.toContain(DEVICE);
  });
});

describe('trending', () => {
  it('counts views least, and guests only up to a limit', () => {
    const { view, guestView, guestViewCap, wishlist } = TRENDING_WEIGHTS;
    expect(guestView).toBeLessThan(view);
    expect(view).toBeLessThan(wishlist);
    const sql = scoreSql();
    expect(sql.sql).toContain('LEAST(');
    expect(sql.values).toContain(guestViewCap);
  });
});

describe('ShopperGuard', () => {
  const run = async (headers: Record<string, string>, user?: object) => {
    const req: any = {
      headers,
      user,
      get: (name: string) => headers[name.toLowerCase()],
    };
    mockLogin.mockReset().mockResolvedValue(true);
    await new ShopperGuard().canActivate({
      switchToHttp: () => ({ getRequest: () => req }),
    } as any);
    return { shopper: req.shopper, checked: mockLogin.mock.calls.length };
  };

  it('no token: a guest, known by the device when it says so', async () => {
    expect(await run({})).toEqual({ shopper: nobody, checked: 0 });
    expect(await run({ 'x-visitor-id': ` ${DEVICE.toUpperCase()} ` })).toEqual({
      shopper: guest,
      checked: 0,
    });
  });

  it('a token is always checked', async () => {
    expect(
      await run(
        { authorization: 'Bearer x', 'x-visitor-id': DEVICE },
        { id: USER },
      ),
    ).toEqual({ shopper: customerOnDevice, checked: 1 });
  });

  it('a bad token is refused, not taken for a guest', async () => {
    const guard = new ShopperGuard();
    mockLogin.mockReset().mockRejectedValue(new Error('SESSION_EXPIRED'));
    const req = {
      headers: { authorization: 'Bearer x' },
      get: () => undefined,
    };
    await expect(
      guard.canActivate({
        switchToHttp: () => ({ getRequest: () => req }),
      } as any),
    ).rejects.toThrow('SESSION_EXPIRED');
  });

  it('refuses a device id that is not a UUID', async () => {
    expect(await codeOf(run({ 'x-visitor-id': '1 OR 1=1' }))).toBe(
      'VISITOR_ID_INVALID',
    );
  });
});

describe('ProductViewService', () => {
  const setup = () => {
    const prisma: any = {
      catalogProduct: {
        findUnique: jest.fn().mockResolvedValue({
          catalogStatus: CatalogStatus.ACTIVE,
          deletedAt: null,
        }),
      },
      productView: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const products: any = { tiles: jest.fn().mockResolvedValue([]) };
    return {
      prisma,
      products,
      views: new ProductViewService(prisma, products),
    };
  };
  const statements = (prisma: any): string[] =>
    prisma.$executeRaw.mock.calls.map(([parts]: [string[]]) => parts.join('?'));

  it('records for a guest without touching any account', async () => {
    const { prisma, views } = setup();
    await views.record(guest, uid(100));
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw.mock.calls[0]).toContain(DEVICE);
  });

  it('a customer on a known device first takes over its views', async () => {
    const { prisma, views } = setup();
    await views.record(customerOnDevice, uid(100));
    const [claim, insert] = statements(prisma);
    expect(claim).toContain('DELETE FROM product_views WHERE visitor_id');
    expect(insert).toContain('INSERT INTO product_views');
    expect(prisma.$executeRaw.mock.calls[1]).toContain(USER);
    expect(prisma.$executeRaw.mock.calls[1]).not.toContain(DEVICE);
  });

  it('needs somebody to record it for, and a product that is live', async () => {
    const { prisma, views } = setup();
    expect(await codeOf(views.record(nobody, uid(100)))).toBe(
      'VISITOR_ID_INVALID',
    );
    for (const product of [
      null,
      { catalogStatus: CatalogStatus.DRAFT, deletedAt: null },
      { catalogStatus: CatalogStatus.ACTIVE, deletedAt: NOW },
    ]) {
      prisma.catalogProduct.findUnique.mockResolvedValue(product);
      expect(await codeOf(views.record(guest, uid(100)))).toBe(
        'PRODUCT_UNAVAILABLE',
      );
    }
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('lists the own views only, newest first, and pages them', async () => {
    const { prisma, products, views } = setup();
    prisma.productView.findMany.mockResolvedValue([
      { productId: uid(3) },
      { productId: uid(1) },
      { productId: uid(2) },
    ]);
    products.tiles.mockResolvedValue([tile(3), tile(1, false), tile(2)]);
    const found = await views.recent(customer, {
      limit: 2,
      page: 2,
      excludeProductId: uid(9),
    });
    const args = prisma.productView.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({
      userId: USER,
      productId: { not: uid(9) },
    });
    expect(args.take).toBe(MAX_RECENT);
    expect(products.tiles).toHaveBeenCalledWith(
      [uid(3), uid(1), uid(2)],
      undefined,
    );
    // The sold-out one stays on the list.
    expect(found.data.map((t) => t.id)).toEqual([uid(2)]);
    expect(found.meta).toEqual({
      total_pages: 2,
      total_items: 3,
      current_page: 2,
      per_page: 2,
    });
  });

  it('shows and deletes nothing when it does not know who is asking', async () => {
    const { prisma, views } = setup();
    expect((await views.recent(nobody, {})).data).toEqual([]);
    await views.forget(nobody);
    expect(prisma.productView.findMany).not.toHaveBeenCalled();
    expect(prisma.productView.deleteMany).not.toHaveBeenCalled();
  });

  it('forgets one product or all, only of the shopper', async () => {
    const { prisma, views } = setup();
    await views.forget(customer, uid(5));
    await views.forget(guest);
    expect(
      prisma.productView.deleteMany.mock.calls.map(([a]: any) => a),
    ).toEqual([
      { where: { userId: USER, productId: uid(5) } },
      { where: { visitorId: DEVICE, productId: undefined } },
    ]);
  });

  it('deletes views after 90 days; a failure does not stop the server', async () => {
    const { prisma, views } = setup();
    await views.deleteOld(NOW);
    expect(prisma.productView.deleteMany).toHaveBeenCalledWith({
      where: { lastViewedAt: { lt: daysAgo(90) } },
    });
    prisma.productView.deleteMany.mockRejectedValue(new Error('down'));
    jest.spyOn((views as any).logger, 'error').mockImplementation(() => {});
    await expect(views.deleteOld(NOW)).resolves.toBeUndefined();
  });
});

describe('RecommendationService', () => {
  const setup = (signals: Signal[]) => {
    const prisma: any = { $queryRaw: jest.fn().mockResolvedValue(signals) };
    const products: any = {
      page: jest.fn().mockResolvedValue({ data: [tile(1)], meta: {} }),
    };
    const views: any = { claim: jest.fn().mockResolvedValue(undefined) };
    return {
      prisma,
      products,
      service: new RecommendationService(prisma, products, views),
    };
  };

  it('nothing known: what is popular, and it says so', async () => {
    const { prisma, products, service } = setup([]);
    expect((await service.list(nobody, {})).basis).toBe('TRENDING');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect((await service.list(guest, {})).basis).toBe('TRENDING');
    expect(products.page.mock.calls[0][0].inStock).toBe(true);
  });

  it('leaves out what is in the cart or was bought, not what was viewed', async () => {
    const { products, service } = setup([
      signal({ productId: uid(1) }),
      signal({ productId: uid(2), kind: 'CART' }),
      signal({ productId: uid(3), kind: 'ORDER' }),
    ]);
    const found = await service.list(customer, { page: 2, limit: 5 });
    expect(found.basis).toBe('PERSONAL');
    const [search, page] = products.page.mock.calls[0];
    expect(search.extra.at(-1).values).toEqual([[uid(2), uid(3)]]);
    expect(page).toEqual({ page: 2, limit: 5 });
  });

  it('same-day needs a pincode, like the product list', async () => {
    const { prisma, service } = setup([]);
    prisma.deliverySetting = { findUnique: jest.fn().mockResolvedValue(null) };
    expect(
      await codeOf(
        service.list(guest, { deliveryType: DeliveryType.SAME_DAY }),
      ),
    ).toBe('SAME_DAY_PINCODE_REQUIRED');
  });
});
