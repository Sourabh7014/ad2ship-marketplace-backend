/**
 * Product views, recently viewed, recommendations and the views in "Trending", over HTTP against
 * the real local database. Mocks cannot show the SQL.
 *
 *   pnpm test:activity
 *
 * Needs a migrated local database with at least 12 live products in stock. Everything runs in ONE
 * transaction that is rolled back at the end, so nothing is left behind. It refuses to run against
 * a database that is not on this computer.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..').replaceAll('\\', '/');
for (const l of fs.readFileSync(root + '/.env', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
}
if (
  !['localhost', '127.0.0.1'].includes(
    new URL(process.env.DATABASE_URL).hostname,
  )
) {
  console.error('DATABASE_URL is not a local database: not running.');
  process.exit(1);
}
process.env.NODE_ENV = 'test';
process.chdir(__dirname);
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const { SchedulerRegistry } = require('@nestjs/schedule');
const { JwtService } = require('@nestjs/jwt');
const request = require('supertest');
const { PrismaClient } = require('@prisma/client');
const { createHash, randomUUID } = require('crypto');
const load = (file) => require(root + '/build/openapi/src/' + file);
const { AppModule } = load('app.module');
const { PrismaService } = load('database/prisma.service');
const { TransformInterceptor } = load(
  'common/interceptors/transform.interceptor',
);
const { HttpExceptionFilter } = load('common/filters/http-exception.filter');
const { validationExceptionFactory } = load(
  'common/validation/validation-exception.factory',
);
const { PopularityService, TRENDING_WEIGHTS } = load(
  'modules/homepage/popularity.service',
);
const { ProductViewService } = load(
  'modules/user/activity/product-view.service',
);
const { UserProfileService } = load('modules/user/profile/profile.service');

const ROLLBACK = new Error('ROLLBACK');
let pass = 0;
const failures = [];
const check = (name, ok, extra) => {
  if (ok) return void pass++;
  failures.push(name);
  console.log(
    '  FAIL',
    name,
    extra === undefined ? '' : JSON.stringify(extra).slice(0, 900),
  );
};
const eq = (name, got, want) =>
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

(async () => {
  const base = new PrismaClient();
  let sp = 0;
  try {
    await base.$transaction(
      async (tx) => {
        const savepoint = async (work) => {
          const name = 'sp' + ++sp;
          await tx.$executeRawUnsafe('SAVEPOINT ' + name);
          try {
            const result = await work();
            await tx.$executeRawUnsafe('RELEASE SAVEPOINT ' + name);
            return result;
          } catch (e) {
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT ' + name);
            throw e;
          }
        };
        const proxy = new Proxy(tx, {
          get(t, k) {
            if (k === '$transaction')
              return async (arg) =>
                Array.isArray(arg)
                  ? Promise.all(arg)
                  : savepoint(() => arg(proxy));
            if (
              [
                '$connect',
                '$disconnect',
                'onModuleInit',
                'onModuleDestroy',
              ].includes(k)
            )
              return async () => {};
            return t[k];
          },
        });
        const mod = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(PrismaService)
          .useValue(proxy)
          .compile();
        const app = mod.createNestApplication({ logger: ['error', 'warn'] });
        app.useGlobalPipes(
          new ValidationPipe({
            whitelist: true,
            transform: true,
            exceptionFactory: validationExceptionFactory,
          }),
        );
        app.useGlobalInterceptors(new TransformInterceptor(app.get(Reflector)));
        app.useGlobalFilters(new HttpExceptionFilter());
        await app.init();
        for (const job of app.get(SchedulerRegistry).getCronJobs().values())
          job.stop();
        const http = request(app.getHttpServer());

        const jwt = new JwtService({ secret: process.env.JWT_SECRET });
        const newCustomer = async () => {
          const user = await tx.user.create({
            data: { phone: '1' + String(Date.now() + ++sp).slice(-11) },
          });
          const token = jwt.sign(
            { sub: user.id },
            {
              audience: 'ad2ship-customer',
              issuer: 'ad2ship-marketplace',
              expiresIn: '1h',
            },
          );
          await tx.refreshToken.create({
            data: {
              userId: user.id,
              tokenHash: createHash('sha256').update(token).digest('hex'),
              expiresAt: new Date(Date.now() + 3600e3),
            },
          });
          return { id: user.id, token };
        };
        /** who: { token?, device? } */
        const call = async (method, url, who = {}, body) => {
          let r = http[method]('/user' + url);
          if (who.token) r = r.set('Authorization', 'Bearer ' + who.token);
          if (who.device) r = r.set('X-Visitor-Id', who.device);
          const res = body ? await r.send(body) : await r;
          return {
            s: res.status,
            b: res.body,
            d: res.body?.data,
            h: res.headers,
          };
        };
        const view = (who, id) => call('post', `/products/${id}/view`, who);
        const recent = async (who, query = '') =>
          (await call('get', '/recently-viewed' + query, who)).d?.products?.map(
            (p) => p.id,
          );
        /** Every page, so paging is checked as well. */
        const recommended = async (who) => {
          const ids = [];
          for (let page = 1, more = true; more; page++) {
            const r = await call(
              'get',
              `/recommendations?limit=25&page=${page}`,
              who,
            );
            ids.push(...r.d.products.map((p) => p.id));
            more = r.b.link.next;
          }
          return ids;
        };

        // ---------------------------------------------------------- catalog facts
        const stock = (
          await call('get', '/products?inStock=true&limit=100')
        ).d.products.map((p) => p.id);
        const facts = await tx.catalogProduct.findMany({
          where: {
            id: { in: stock },
            category: { isActive: true },
            brand: { isActive: true },
          },
          select: { id: true, categoryId: true, gender: true },
        });
        const factOf = new Map(facts.map((f) => [f.id, f]));
        const groups = new Map();
        for (const f of facts)
          groups.set(f.categoryId, [...(groups.get(f.categoryId) ?? []), f.id]);
        const [big, other] = [...groups.values()].sort(
          (a, b) => b.length - a.length,
        );
        if (facts.length < 12 || big.length < 4 || other.length < 2)
          throw new Error('Not enough live products in stock for this test.');
        const [A, B] = big;
        const C = other[0];

        // ------------------------------------------------------------- recording
        const guest = { device: randomUUID() };
        let r = await view({}, A);
        check(
          'nobody to remember it for → 400',
          r.s === 400 && r.b.code === 'VISITOR_ID_INVALID',
          r,
        );
        r = await view({ device: 'abc' }, A);
        check('device id that is no UUID → 400', r.s === 400, r);
        r = await view({ token: 'not-a-token' }, A);
        check('bad token → 401', r.s === 401, r);
        r = await view(guest, randomUUID());
        check('unknown product → 404', r.s === 404, r);
        r = await view(guest, 'abc');
        check('bad product id → 400', r.s === 400, r);
        r = await view(guest, A);
        check('guest view', r.s === 200 && r.d === null, r);
        await view(guest, B);
        await view(guest, C);
        eq('last viewed first', await recent(guest), [C, B, A]);
        eq(
          'without the open product',
          await recent(guest, '?excludeProductId=' + C),
          [B, A],
        );
        await view(guest, A);
        eq('viewed again → first', await recent(guest), [A, C, B]);
        const rowOf = (where) => tx.productView.findFirstOrThrow({ where });
        const ofGuest = { visitorId: guest.device, productId: A };
        eq('a reload is one view', (await rowOf(ofGuest)).viewCount, 1);
        await tx.$executeRaw`UPDATE product_views SET last_viewed_at = last_viewed_at - interval '5 minutes'
          WHERE visitor_id = ${guest.device}::uuid AND product_id = ${A}::uuid`;
        await view(guest, A);
        const again = await rowOf(ofGuest);
        check(
          'later it is a second one, in UTC',
          again.viewCount === 2 &&
            Math.abs(Date.now() - again.lastViewedAt.getTime()) < 60_000,
          again,
        );
        r = await call('get', '/recently-viewed?limit=2&page=2', guest);
        check(
          'paging',
          r.d.products.length === 1 &&
            r.b.meta.total_items === 3 &&
            r.b.link.next === false,
          r.b,
        );
        eq('never cached', r.h['cache-control'], 'private, no-store');
        eq('another device sees nothing', await recent({ device: randomUUID() }), []);
        eq('nor does nobody', await recent({}), []);
        // The admin's switch decides, whatever it is set to on this database.
        const sameDay = async (isEnabled) => {
          await tx.deliverySetting.upsert({
            where: { deliveryType: 'SAME_DAY' },
            create: { deliveryType: 'SAME_DAY', isEnabled },
            update: { isEnabled },
          });
          return Promise.all(
            ['/recently-viewed', '/recommendations'].map((url) =>
              call('get', url + '?deliveryType=SAME_DAY', guest),
            ),
          );
        };
        check(
          'same-day needs a pincode',
          (await sameDay(true)).every((x) => x.s === 400),
        );
        check(
          'switched off it shows nothing',
          (await sameDay(false)).every(
            (x) => x.s === 200 && x.d.products.length === 0,
          ),
        );

        // ------------------------------------------------------- recommendations
        r = await call('get', '/recommendations', {});
        check(
          'nothing known → trending',
          r.s === 200 && r.d.basis === 'TRENDING' && r.d.products.length > 0,
          r.b,
        );
        const fan = { device: randomUUID() };
        await view(fan, A);
        r = await call('get', '/recommendations?limit=5', fan);
        check(
          'one view is enough to be personal',
          r.d.basis === 'PERSONAL' && r.d.products.every((p) => p.inStock),
          r.b,
        );
        let ids = await recommended(fan);
        eq('every product once', new Set(ids).size, ids.length);
        eq('all that can be bought', ids.length, facts.length);
        eq('the viewed one comes last', ids.at(-1), A);
        const same = big.filter(
          (id) => id !== A && factOf.get(id).gender === factOf.get(A).gender,
        );
        check(
          'the same kind and gender comes first',
          ids.slice(0, same.length).every((id) => same.includes(id)),
          ids.slice(0, same.length),
        );

        // ----------------------------------------------------------------- login
        const me = await newCustomer();
        await view(me, A);
        eq('a customer starts empty', await recent(me), [A]);
        const both = { ...me, device: guest.device };
        eq(
          'the views from before the login join in',
          (await recent(both)).sort(),
          [A, B, C].sort(),
        );
        eq(
          'and are added up',
          (await rowOf({ userId: me.id, productId: A })).viewCount,
          3,
        );
        eq('the device has none left', await recent(guest), []);
        eq('also without the device', (await recent(me)).length, 3);

        const listing = (await call('get', '/products/' + B)).d.sizes.find(
          (s) => s.inStock,
        ).listingId;
        r = await call('post', '/cart/items', me, {
          listingId: listing,
          quantity: 1,
        });
        check('into the cart', r.s < 300, r.b);
        r = await call('post', '/wishlist', me, { productId: other[1] });
        check('onto the wishlist', r.s < 300, r.b);
        ids = await recommended(me);
        check('what is in the cart is not recommended', !ids.includes(B));
        eq(
          'viewed and saved products come last',
          ids.slice(-3).sort(),
          [A, C, other[1]].sort(),
        );

        // --------------------------------------------------------------- forget
        r = await call('delete', '/recently-viewed/' + C, me);
        check('remove one', r.s === 200, r.b);
        check('it is gone', !(await recent(me)).includes(C));
        check(
          'twice is no error',
          (await call('delete', '/recently-viewed/' + C, me)).s === 200,
        );
        eq('others keep theirs', await recent(fan), [A]);
        await call('delete', '/recently-viewed', me);
        eq('clear', await recent(me), []);

        // ------------------------------------------------------------- trending
        const popularity = app.get(PopularityService);
        const score = async () => {
          await tx.productPopularity.deleteMany();
          await popularity.rebuild();
          return (
            (await tx.productPopularity.findUnique({
              where: { productId: C },
            })) ?? { score: 0, viewers: 0 }
          );
        };
        await tx.productView.deleteMany({ where: { productId: C } });
        const before = await score();
        await view(me, C);
        const viewed = await score();
        check(
          'a customer view counts',
          viewed.viewers === before.viewers + 1 &&
            Math.abs(viewed.score - before.score - TRENDING_WEIGHTS.view) <
              0.05,
          { before, viewed },
        );
        await tx.productView.createMany({
          data: Array.from({ length: 200 }, () => ({
            visitorId: randomUUID(),
            productId: C,
          })),
        });
        const flooded = await score();
        check(
          '200 made-up guests add no more than the limit',
          flooded.viewers === viewed.viewers + 200 &&
            Math.abs(
              flooded.score - viewed.score - TRENDING_WEIGHTS.guestViewCap,
            ) < 0.05,
          { viewed, flooded },
        );
        await tx.user.update({
          where: { id: me.id },
          data: { status: 'BLOCKED' },
        });
        eq(
          'a blocked customer does not count',
          (await score()).viewers,
          flooded.viewers - 1,
        );
        eq('and cannot ask', (await call('get', '/recommendations', me)).s, 403);

        // ------------------------------------------------------------- deleting
        const leaving = await newCustomer();
        await view(leaving, A);
        await app.get(UserProfileService).deleteAccount(leaving.id, {});
        eq(
          'closing the account forgets the views',
          await tx.productView.count({ where: { userId: leaving.id } }),
          0,
        );
        const old = { device: randomUUID() };
        await view(old, A);
        await view(old, B);
        await tx.$executeRaw`UPDATE product_views SET last_viewed_at = last_viewed_at - interval '91 days'
          WHERE visitor_id = ${old.device}::uuid AND product_id = ${A}::uuid`;
        await app.get(ProductViewService).deleteOld();
        eq('views end after 90 days', await recent(old), [B]);
        const refused = await savepoint(
          () =>
            tx.$executeRaw`INSERT INTO product_views (id, product_id) VALUES (gen_random_uuid(), ${A}::uuid)`,
        ).then(
          () => false,
          (e) => /product_views_one_viewer/.test(String(e.message)),
        );
        check('the database refuses a view of nobody', refused);

        // ------------------------------------------------------------ rate limit
        let last;
        let sent = 0;
        do {
          last = await view(old, randomUUID());
          sent++;
        } while (last.s === 404 && sent <= 310);
        check(
          'too many from one address → 429',
          last.s === 429 && last.b.code === 'TOO_MANY_REQUESTS',
          { sent, last },
        );
        check('reading still works', (await recent(old)).length === 1);

        await app.close();
        throw ROLLBACK;
      },
      { timeout: 180_000, maxWait: 20_000 },
    );
  } catch (e) {
    if (e !== ROLLBACK) {
      console.error(e);
      failures.push('stopped early');
    }
  } finally {
    await base.$disconnect();
  }
  console.log(`${pass} passed, ${failures.length} failed (rolled back)`);
  process.exit(failures.length ? 1 : 0);
})();
