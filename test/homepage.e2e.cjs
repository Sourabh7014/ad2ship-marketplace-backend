/**
 * The homepage APIs over HTTP, against the real local database: admin draft → publish → what the
 * app and the website get → schedule, rollback, same-day, live edits.
 *
 *   pnpm test:homepage [file for sample responses]
 *
 * Needs a migrated and seeded local database with a few live products in stock. Everything runs in
 * ONE transaction that is rolled back at the end, and pictures stay in memory, so nothing is left
 * behind. It refuses to run against a database that is not on this computer.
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
process.env.HOME_LINK_HOSTS = 'brand.example.com';
process.chdir(__dirname);
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const request = require('supertest');
const { PrismaClient } = require('@prisma/client');
const { createHash, randomUUID } = require('crypto');
const { Readable } = require('stream');
const B = root + '/build/openapi/src/';
const { AppModule } = require(B + 'app.module');
const { PrismaService } = require(B + 'database/prisma.service');
const { R2StorageService } = require(B + 'common/storage/r2-storage.service');
const { TransformInterceptor } = require(
  B + 'common/interceptors/transform.interceptor',
);
const { HttpExceptionFilter } = require(
  B + 'common/filters/http-exception.filter',
);
const { validationExceptionFactory } = require(
  B + 'common/validation/validation-exception.factory',
);
const { PopularityService } = require(
  B + 'modules/homepage/popularity.service',
);

const ROLLBACK = new Error('ROLLBACK');
let pass = 0;
const failures = [];
const check = (name, ok, extra) => {
  if (ok) pass++;
  else {
    failures.push(name);
    console.log(
      '  FAIL',
      name,
      extra === undefined ? '' : JSON.stringify(extra).slice(0, 900),
    );
  }
};
const eq = (name, got, want) =>
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

function png(w, h) {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}

(async () => {
  const base = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
  let queries = 0;
  let counting = false;
  base.$on('query', () => {
    if (counting) queries++;
  });
  let sp = 0;
  try {
    await base.$transaction(
      async (tx) => {
        const proxy = new Proxy(tx, {
          get(t, k) {
            if (k === '$transaction')
              return async (arg) => {
                if (Array.isArray(arg)) return Promise.all(arg);
                const name = 'sp' + ++sp;
                await tx.$executeRawUnsafe('SAVEPOINT ' + name);
                try {
                  const r = await arg(proxy);
                  await tx.$executeRawUnsafe('RELEASE SAVEPOINT ' + name);
                  return r;
                } catch (e) {
                  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT ' + name);
                  throw e;
                }
              };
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
        const files = new Map();
        const r2 = {
          put: async (key, body) => void files.set(key, body),
          get: async (key) =>
            files.has(key) ? { stream: Readable.from(files.get(key)) } : null,
          head: async (key) => (files.has(key) ? {} : null),
          delete: async () => {},
        };
        const mod = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(PrismaService)
          .useValue(proxy)
          .overrideProvider(R2StorageService)
          .useValue(r2)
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
        const http = request(app.getHttpServer());

        // ------------------------------------------------------------ logins
        const { JwtService } = require('@nestjs/jwt');
        const jwt = new JwtService({ secret: process.env.JWT_SECRET });
        const login = async (code) => {
          const role = await tx.adminRole.findUniqueOrThrow({
            where: { code },
          });
          const admin = await tx.admin.create({
            data: {
              roleId: role.id,
              name: 'E2E ' + code,
              email: `e2e-${randomUUID()}@example.com`,
              password: 'x',
            },
          });
          const token = jwt.sign(
            { sub: admin.id },
            {
              audience: 'ad2ship-admin',
              issuer: 'ad2ship-marketplace',
              expiresIn: '1h',
            },
          );
          await tx.refreshToken.create({
            data: {
              adminId: admin.id,
              tokenHash: createHash('sha256').update(token).digest('hex'),
              expiresAt: new Date(Date.now() + 3600e3),
            },
          });
          return token;
        };
        const T = await login('CONTENT_MANAGER');
        const K = await login('KYC_REVIEWER');
        const call = async (method, url, body, token = T) => {
          let r = http[method](url);
          if (token) r = r.set('Authorization', 'Bearer ' + token);
          const res = body !== undefined ? await r.send(body) : await r;
          return {
            s: res.status,
            b: res.body,
            d: res.body?.data,
            h: res.headers,
          };
        };
        const get = (url, token = null) => call('get', url, undefined, token);
        const A = '/admin/homepages';

        // ------------------------------------------------------------ access
        let r = await get(A);
        check('no token → 401', r.s === 401 && r.b.code === 'AUTH_REQUIRED', r);
        r = await call('get', A, undefined, K);
        check(
          'wrong role → 403 with the missing permission',
          r.s === 403 &&
            r.b.details?.missingPermissions?.[0] === 'homepage.read',
          r.b,
        );
        r = await call('get', A);
        check(
          'overview',
          r.s === 200 &&
            r.d.homepages.length === 2 &&
            r.d.homepages.every((h) => h.live === null),
          r.b,
        );
        check(
          'section rules are sent',
          r.d.sectionTypes.some(
            (t) => t.type === 'HERO_WITH_SIDE_BANNERS' && t.slots.length === 5,
          ) && r.d.itemKinds.length === 9,
          r.d.sectionTypes?.[0],
        );

        // ------------------------------------------------------- nothing published
        r = await get('/user/home/app');
        check(
          'app before publishing',
          r.s === 200 &&
            r.d.version === 0 &&
            r.d.sections.length === 0 &&
            r.d.selectedTab === 'ALL',
          r.b,
        );
        eq(
          'tabs that are on',
          r.d.tabs.map((t) => t.key),
          ['ALL', 'WOMEN', 'MEN', 'KIDS', 'BEAUTY'],
        );
        check(
          'delivery unknown without pincode',
          r.d.delivery.status === 'UNKNOWN' &&
            r.d.delivery.reason === 'PINCODE_REQUIRED' &&
            r.d.delivery.freeDeliveryAbove === null,
          r.d.delivery,
        );
        check(
          'bad pincode → 400',
          (await get('/user/home/app?pincode=12')).s === 400,
        );
        r = await get('/user/home/web');
        check(
          'web has no tabs',
          r.s === 200 && !('tabs' in r.d) && !('selectedTab' in r.d),
          r.d,
        );

        // ------------------------------------------------------------- draft
        r = await call('get', A + '/app/draft');
        check('no draft → 200 null', r.s === 200 && r.d === null, r.b);
        check(
          'unknown platform → 404',
          (await call('get', A + '/tv/draft')).s === 404,
        );
        r = await call('post', A + '/app/draft', {});
        check(
          'create draft',
          r.s === 201 &&
            r.d.revision === 1 &&
            r.d.number === 1 &&
            r.d.sections.length === 0,
          r.b,
        );
        r = await call('post', A + '/app/draft', {});
        check(
          'second draft → 409',
          r.s === 409 && r.b.code === 'HOMEPAGE_DRAFT_EXISTS',
          r.b,
        );

        let rev = 1;
        const D = { app: A + '/app', web: A + '/web' };
        let draft;
        const edit = async (name, method, url, body = {}) => {
          const del = method === 'delete';
          const res = await call(
            method,
            url + (del ? `?revision=${rev}` : ''),
            del ? undefined : { revision: rev, ...body },
          );
          check(name, res.s < 300, res.b);
          if (res.s < 300) {
            rev = res.d.revision;
            draft = res.d;
          }
          return res;
        };
        const sectionOf = (key) => draft.sections.find((s) => s.key === key);

        // ------------------------------------------------------------ pictures
        const upload = async (w, h, buf = png(w, h), name = 'a.png') =>
          await http
            .post(A + '/media')
            .set('Authorization', 'Bearer ' + T)
            .attach('file', buf, name);
        let up = await upload(1236, 750);
        check(
          'upload reads the size',
          up.status === 201 &&
            up.body.data.width === 1236 &&
            up.body.data.height === 750,
          up.body,
        );
        const img = up.body.data.id;
        up = await upload(0, 0, Buffer.from('not an image at all'));
        check('upload refuses other files', up.status === 400, up.body);
        r = await get(`/user/home/media/${img}/file`);
        check('a picture nothing live uses is not public', r.s === 404, r.b);
        check(
          'and its 404 is not cached',
          !r.h['cache-control'],
          r.h['cache-control'],
        );
        check(
          'errors are not cached',
          !(await get('/user/home/app?pincode=12')).h['cache-control'],
        );
        check(
          'admins can load it',
          (await call('get', `${A}/media/${img}/file`)).s === 200,
        );

        // ------------------------------------------------------------- catalog facts
        const cat = async (slug) =>
          (await tx.category.findUniqueOrThrow({ where: { slug } })).id;
        const SAREES = await cat('sarees');
        const KURTAS = await cat('kurtas');
        const TROUSERS = await cat('trousers');
        const TOPWEAR = await cat('topwear');
        const FOOTWEAR = await cat('footwear');
        const BEAUTY = await cat('personal-care');

        // ------------------------------------------------------------- banners
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Hero',
          imageId: img,
        });
        check(
          'banner needs a title or description',
          r.s === 400 && r.b.errors[0].field === 'altText',
          r.b,
        );
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Hero',
          imageId: img,
          title: 'x',
          theme: 'pink',
        });
        check(
          'app banner has no theme',
          r.s === 400 && r.b.errors[0].field === 'theme',
          r.b,
        );
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Hero',
          imageId: img,
          title: 'x',
          action: { type: 'EXTERNAL_URL', url: 'http://brand.example.com' },
        });
        check(
          'only https links',
          r.s === 400 && r.b.errors[0].field === 'action.url',
          r.b,
        );
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Hero',
          imageId: img,
          title: 'x',
          action: { type: 'EXTERNAL_URL', url: 'https://evil.example.org' },
        });
        check('only approved hosts', r.s === 400, r.b);
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Hero',
          imageId: img,
          title: 'x',
          action: { type: 'CATEGORY', targetId: randomUUID() },
        });
        check(
          'link target must exist',
          r.s === 400 && r.b.errors[0].field === 'action.targetId',
          r.b,
        );
        r = await call('post', '/admin/banners', {
          platform: 'APP',
          name: 'Festive hero',
          imageId: img,
          tag: 'Festive edit',
          offerPrefix: 'Up to',
          title: '55% OFF',
          ctaLabel: 'Shop now',
          action: {
            type: 'CATEGORY',
            targetId: SAREES,
            filters: { maxPrice: 5000, gender: ['women'] },
          },
        });
        check(
          'create banner',
          r.s === 201 &&
            r.d.status === 'ACTIVE' &&
            r.d.isLive === false &&
            r.d.action.filters.gender[0] === 'WOMEN',
          r.b,
        );
        const hero = r.d?.id;
        r = await call('post', '/admin/banners', {
          platform: 'WEB',
          name: 'Web one',
          imageId: img,
          title: 'Web',
        });
        const webBanner = r.d?.id;

        // ------------------------------------------------------------ sections (app)
        r = await call('post', D.app + '/sections', {
          revision: rev,
          type: 'TRUST_STRIP',
        });
        check(
          'website section refused on the app',
          r.s === 400 && r.b.errors[0].field === 'type',
          r.b,
        );
        await edit('add slider', 'post', D.app + '/sections', {
          type: 'BANNER_SLIDER',
          key: 'hero',
        });
        r = await call('post', D.app + '/sections', {
          revision: 1,
          type: 'BUDGET_GRID',
        });
        check(
          'old revision → 409',
          r.s === 409 && r.b.code === 'HOMEPAGE_DRAFT_CHANGED',
          r.b,
        );
        r = await call(
          'post',
          `${D.app}/sections/${sectionOf('hero').id}/items`,
          { revision: rev, bannerId: webBanner },
        );
        check(
          'website banner refused on the app',
          r.s === 400 && r.b.errors[0].field === 'bannerId',
          r.b,
        );
        r = await call(
          'post',
          `${D.app}/sections/${sectionOf('hero').id}/items`,
          { revision: rev, title: 'x' },
        );
        check(
          'wrong item fields are named',
          r.s === 400 &&
            r.b.errors.some((e) => e.field === 'bannerId') &&
            r.b.errors.some((e) => e.field === 'title'),
          r.b,
        );
        await edit(
          'add banner item',
          'post',
          `${D.app}/sections/${sectionOf('hero').id}/items`,
          { bannerId: hero },
        );

        await edit('add nav', 'post', D.app + '/sections', {
          type: 'CATEGORY_NAV',
          title: 'Categories',
        });
        eq('key from the title', draft.sections[1].key, 'categories');
        for (const c of [SAREES, KURTAS, FOOTWEAR, TROUSERS])
          await edit(
            'add tile',
            'post',
            `${D.app}/sections/${sectionOf('categories').id}/items`,
            { categoryId: c },
          );
        await edit(
          'add link tile',
          'post',
          `${D.app}/sections/${sectionOf('categories').id}/items`,
          {
            title: 'Cheap',
            action: { type: 'SEARCH', filters: { maxPrice: 600 } },
          },
        );

        await edit('add budget', 'post', D.app + '/sections', {
          type: 'BUDGET_GRID',
          title: 'Shop by budget',
        });
        for (const maxPrice of [299, 499, 1499])
          await edit(
            'add card',
            'post',
            `${D.app}/sections/${sectionOf('shop-by-budget').id}/items`,
            { maxPrice },
          );
        r = await call(
          'post',
          `${D.app}/sections/${sectionOf('shop-by-budget').id}/items`,
          { revision: rev, minPrice: 900, maxPrice: 100 },
        );
        check(
          'price range the wrong way round',
          r.s === 400 && r.b.errors[0].field === 'maxPrice',
          r.b,
        );

        await edit('add new arrivals', 'post', D.app + '/sections', {
          type: 'PRODUCT_CAROUSEL',
          title: 'New arrivals',
          source: 'NEW_ARRIVALS',
          itemLimit: 6,
        });
        await edit('add trending', 'post', D.app + '/sections', {
          type: 'PRODUCT_CAROUSEL',
          title: 'Trending now',
          source: 'TRENDING_PRODUCTS',
          itemLimit: 5,
        });
        r = await call('post', D.app + '/sections', {
          revision: rev,
          type: 'PRODUCT_CAROUSEL',
          title: 'x',
          source: 'HYBRID',
        });
        check(
          'HYBRID needs a fill source',
          r.s === 400 && r.b.errors[0].field === 'fillSource',
          r.b,
        );

        // ------------------------------------------------------- collections & campaign
        const live = (await get('/user/products?inStock=true&limit=100')).b;
        check(
          'inStock lists only products in stock',
          live.data.products.length > 5 &&
            live.data.products.every((p) => p.inStock),
          live.meta,
        );
        const [p1, p2, p3] = live.data.products.slice(3).map((p) => p.id);
        r = await call('post', '/admin/collections', {
          title: 'Picked by hand',
          type: 'MANUAL',
        });
        check(
          'MANUAL needs products',
          r.s === 400 && r.b.errors[0].field === 'productIds',
          r.b,
        );
        r = await call('post', '/admin/collections', {
          title: 'Picked by hand',
          type: 'MANUAL',
          productIds: [p3, p1, p2],
        });
        check(
          'create collection',
          r.s === 201 &&
            r.d.slug === 'picked-by-hand' &&
            r.d.products.length === 3 &&
            r.d.products[0].id === p3,
          r.b,
        );
        const manual = r.d?.id;
        r = await get('/user/collections/picked-by-hand/products');
        eq(
          'collection keeps the chosen order',
          r.d.products.map((p) => p.id),
          [p3, p1, p2],
        );
        check(
          'collection header',
          r.d.collection.title === 'Picked by hand' &&
            r.b.meta.total_items === 3,
          r.b,
        );
        check(
          'also by id',
          (await get(`/user/collections/${manual}/products?limit=1`)).b.meta
            .total_pages === 3,
        );
        check(
          'unknown collection → 404',
          (await get('/user/collections/nope/products')).b.code ===
            'COLLECTION_NOT_FOUND',
        );
        r = await call('post', '/admin/collections', {
          title: 'Party',
          type: 'RULE',
          rule: {
            attributes: { occasion: ['Party', 'Casual', 'Festive', 'Wedding'] },
          },
          sort: 'PRICE_ASC',
        });
        check(
          'RULE collection by product detail',
          r.s === 201 && r.d.rule.attributes.occasion.length === 4,
          r.b,
        );
        const party = await get('/user/collections/party/products?limit=50');
        const partyCount = await tx.$queryRawUnsafe(
          `select count(*)::int n from catalog_products where catalog_status='ACTIVE' and deleted_at is null and (attributes->'occasion') ?| array['Party','Casual','Festive','Wedding']`,
        );
        eq(
          'rule matches the database',
          party.b.meta.total_items,
          partyCount[0].n,
        );
        const prices = party.d.products
          .filter((p) => p.inStock)
          .map((p) => p.price.sellingPrice);
        eq(
          'sorted by price',
          prices,
          [...prices].sort((a, b) => a - b),
        );
        r = await call('post', '/admin/collections', {
          title: 'Footwear first',
          type: 'HYBRID',
          productIds: [p2],
          rule: { categoryIds: [FOOTWEAR] },
        });
        const hybrid = r.d?.id;
        r = await get(`/user/collections/${hybrid}/products?limit=50`);
        check(
          'HYBRID: chosen first, then the rule',
          r.d.products[0].id === p2 && r.d.products.length > 5,
          r.d?.products?.map((p) => p.title),
        );

        const now = Date.now();
        r = await call('post', '/admin/campaigns', {
          name: 'Deal',
          collectionId: manual,
          startsAt: new Date(now + 1000).toISOString(),
          endsAt: new Date(now).toISOString(),
        });
        check(
          'campaign dates checked',
          r.s === 400 && r.b.errors[0].field === 'endsAt',
          r.b,
        );
        r = await call('post', '/admin/campaigns', {
          name: 'Deal',
          collectionId: manual,
          startsAt: '2026-12-01 10:00',
          endsAt: new Date(now + 5e6).toISOString(),
        });
        check(
          'dates need a time zone',
          r.s === 400 && r.b.errors[0].field === 'startsAt',
          r.b,
        );
        r = await call('post', '/admin/campaigns', {
          name: 'Deal',
          collectionId: manual,
          startsAt: new Date(now - 3600e3).toISOString(),
          endsAt: new Date(now + 3600e3).toISOString(),
        });
        check(
          'create campaign',
          r.s === 201 &&
            r.d.status === 'ACTIVE' &&
            r.d.collection.name === 'Picked by hand',
          r.b,
        );
        const deal = r.d?.id;
        await edit('add deal', 'post', D.app + '/sections', {
          type: 'PRODUCT_CAROUSEL',
          title: 'Deal of the Day',
          source: 'CAMPAIGN',
          campaignId: deal,
        });
        await edit('add auto campaign', 'post', D.app + '/sections', {
          type: 'PRODUCT_CAROUSEL',
          key: 'any-campaign',
          source: 'CAMPAIGN',
        });
        await edit('add hybrid', 'post', D.app + '/sections', {
          type: 'PRODUCT_CAROUSEL',
          key: 'hybrid',
          source: 'HYBRID',
          fillSource: 'NEW_ARRIVALS',
          itemLimit: 4,
        });
        await edit(
          'pin',
          'post',
          `${D.app}/sections/${sectionOf('hybrid').id}/items`,
          { productId: p3 },
        );
        const tabs = (await call('get', A + '/tabs')).d.tabs;
        await edit('add women-only', 'post', D.app + '/sections', {
          type: 'CATEGORY_GRID',
          key: 'women-grid',
          tabId: tabs.find((t) => t.key === 'WOMEN').id,
        });
        await edit(
          'its tile',
          'post',
          `${D.app}/sections/${sectionOf('women-grid').id}/items`,
          { categoryId: SAREES },
        );

        // ------------------------------------------------------------ order & edit
        const ids = draft.sections.map((s) => s.id);
        r = await call('patch', D.app + '/sections/reorder', {
          revision: rev,
          ids: ids.slice(1),
        });
        check(
          'reorder must name every section',
          r.s === 400 && r.b.code === 'HOMEPAGE_ORDER_MISMATCH',
          r.b,
        );
        const moved = [ids[0], ids[2], ids[1], ...ids.slice(3)];
        await edit('reorder sections', 'patch', D.app + '/sections/reorder', {
          ids: moved,
        });
        eq(
          'new order',
          draft.sections.map((s) => s.id),
          moved,
        );
        const nav = sectionOf('categories');
        await edit(
          'reorder items',
          'patch',
          `${D.app}/sections/${nav.id}/items/reorder`,
          { ids: nav.items.map((i) => i.id).reverse() },
        );
        eq('items reordered', sectionOf('categories').items[0].title, 'Cheap');
        await edit(
          'edit item',
          'patch',
          `${D.app}/sections/${nav.id}/items/${sectionOf('categories').items[0].id}`,
          { title: 'Under 600' },
        );
        check(
          'edit keeps the link',
          sectionOf('categories').items[0].action.filters.maxPrice === 600,
          sectionOf('categories').items[0],
        );

        // ------------------------------------------------------------ preview & publish
        r = await call('post', D.app + '/preview', { pincode: '110001' });
        check('preview', r.s === 200 && r.d.homepage.sections.length > 5, r.b);
        check(
          'preview: admin picture address',
          r.d.homepage.sections[0].items[0].imageUrl ===
            `/admin/homepages/media/${img}/file`,
          r.d.homepage.sections[0],
        );
        check(
          'preview: budget blocks publishing',
          r.d.issues.some(
            (i) =>
              i.level === 'ERROR' &&
              /exactly 4 items and has 3/.test(i.message),
          ),
          r.d.issues,
        );
        check(
          'preview: warns about an empty tile',
          r.d.issues.some(
            (i) => i.level === 'WARNING' && /Trousers/.test(i.message),
          ),
          r.d.issues,
        );
        r = await call('post', D.app + '/publish', { revision: rev });
        check(
          'publish refused with blockers',
          r.s === 409 &&
            r.b.code === 'HOMEPAGE_NOT_PUBLISHABLE' &&
            r.b.details.blockers.length === 1,
          r.b,
        );
        await edit(
          'fourth card',
          'post',
          `${D.app}/sections/${sectionOf('shop-by-budget').id}/items`,
          { minPrice: 1500, title: 'Premium' },
        );
        r = await call('post', D.app + '/publish', { revision: rev - 1 });
        check(
          'publish needs the current revision',
          r.s === 409 && r.b.code === 'HOMEPAGE_DRAFT_CHANGED',
          r.b,
        );
        r = await call('post', D.app + '/publish', {
          revision: rev,
          note: 'First',
        });
        check(
          'publish',
          r.s === 200 &&
            r.d.state === 'LIVE' &&
            r.d.publishedBy.name === 'E2E CONTENT_MANAGER',
          r.b,
        );
        check(
          'no draft any more',
          (await call('get', D.app + '/draft')).d === null,
        );

        // ------------------------------------------------------------ the app homepage
        counting = true;
        queries = 0;
        let t0 = performance.now();
        let home = await get('/user/home/app');
        const coldMs = performance.now() - t0;
        const coldQueries = queries;
        queries = 0;
        t0 = performance.now();
        await get('/user/home/app');
        const warmMs = performance.now() - t0;
        const warmQueries = queries;
        counting = false;
        console.log(
          `  app home: ${home.d.sections.length} sections, cold ${coldQueries} queries ${coldMs.toFixed(0)} ms, cached ${warmQueries} queries ${warmMs.toFixed(0)} ms, ${JSON.stringify(home.b).length} bytes`,
        );
        check(
          'version 1 is live',
          home.d.version === 1 && home.h['cache-control'].startsWith('public'),
          home.h,
        );
        const S = (key, h = home) => h.d.sections.find((s) => s.key === key);
        eq(
          'types in order',
          home.d.sections.map((s) => s.type),
          [
            'BANNER_SLIDER',
            'BUDGET_GRID',
            'CATEGORY_NAV',
            'PRODUCT_CAROUSEL',
            'PRODUCT_CAROUSEL',
            'PRODUCT_CAROUSEL',
            'PRODUCT_CAROUSEL',
            'PRODUCT_CAROUSEL',
          ],
        );
        const b0 = S('hero').items[0];
        check(
          'banner as shoppers get it',
          b0.title === '55% OFF' &&
            b0.offerPrefix === 'Up to' &&
            b0.imageUrl === `/user/home/media/${img}/file` &&
            b0.action.slug === 'sarees' &&
            b0.action.filters.categoryId === SAREES &&
            !('name' in b0) &&
            !('platform' in b0),
          b0,
        );
        r = await get(b0.imageUrl);
        check(
          'its picture is public now, for good',
          r.s === 200 && /immutable/.test(r.h['cache-control']),
          r.h,
        );
        eq(
          'empty tile left out',
          S('categories').items.map((i) => i.title),
          ['Under 600', 'Footwear', 'Sarees'],
        );
        const q = (f) =>
          '/user/products?limit=100&' +
          Object.entries(f)
            .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
            .join('&');
        for (const card of S('shop-by-budget').items) {
          const list = await get(q(card.action.filters));
          eq(
            `budget count = list: ${card.label}`,
            card.productCount,
            list.b.meta.total_items,
          );
        }
        eq(
          'budget labels',
          S('shop-by-budget').items.map((i) => i.label),
          ['Under ₹299', 'Under ₹499', 'Under ₹1,499', 'Premium'],
        );
        for (const tile of S('categories').items) {
          const list = (await get(q({ ...tile.action.filters, inStock: true })))
            .d.products;
          eq(
            `starting price = cheapest in list: ${tile.title}`,
            tile.startingPrice,
            Math.min(...list.map((p) => p.price.sellingPrice)),
          );
          check(
            `tile has a picture: ${tile.title}`,
            /^\/user\/products\//.test(tile.imageUrl),
            tile,
          );
        }
        const deals = S('deal-of-the-day');
        eq(
          'deal products in order',
          deals.items.map((p) => p.id),
          [p3, p1, p2],
        );
        check(
          'deal end comes with it',
          deals.campaign.id === deal &&
            new Date(deals.campaign.endsAt).getTime() === now + 3600e3 &&
            home.d.serverTime,
          deals.campaign,
        );
        check(
          'auto campaign picked the running one',
          S('any-campaign').campaign.id === deal,
          S('any-campaign')?.campaign,
        );
        check(
          'hybrid: pinned, then new arrivals',
          S('hybrid').items.length === 4 &&
            S('hybrid').items[0].id === p3 &&
            new Set(S('hybrid').items.map((p) => p.id)).size === 4,
          S('hybrid')?.items?.length,
        );
        for (const key of [
          'new-arrivals',
          'trending-now',
          'hybrid',
          'deal-of-the-day',
        ]) {
          const s = S(key);
          check(
            `every card can be bought: ${key}`,
            s.items.every((p) => p.inStock && p.price && p.sizes.length),
            s.items[0],
          );
          const all = await get(
            `/user/home/sections/${s.seeAll.sectionKey}/products?platform=APP&limit=50`,
          );
          eq(
            `see all starts like the preview: ${key}`,
            all.d.products.slice(0, s.items.length).map((p) => p.id),
            s.items.map((p) => p.id),
          );
          const a = await get(
            `/user/home/sections/${key}/products?platform=APP&limit=2&page=1`,
          );
          const b = await get(
            `/user/home/sections/${key}/products?platform=APP&limit=2&page=2`,
          );
          eq(
            `pages do not overlap: ${key}`,
            [...a.d.products, ...b.d.products].map((p) => p.id),
            all.d.products
              .slice(0, 4)
              .map((p) => p.id)
              .slice(0, a.d.products.length + b.d.products.length),
          );
        }
        check(
          'see all of a section that is not there → 404',
          (await get('/user/home/sections/nope/products?platform=APP')).b
            .code === 'HOME_SECTION_NOT_FOUND',
        );
        check(
          'platform is required',
          (await get('/user/home/sections/hybrid/products')).s === 400,
        );
        const tile0 = S('new-arrivals').items[0];
        const same = live.data.products.find((p) => p.id === tile0.id);
        eq('a card is exactly the card of /user/products', tile0, same);

        // tabs
        const women = await get('/user/home/app?tab=women');
        check(
          'tab filters products',
          women.d.selectedTab === 'WOMEN' &&
            S('new-arrivals', women).items.every((p) =>
              ['WOMEN', 'UNISEX'].includes(p.gender),
            ),
          S('new-arrivals', women)?.items?.map((p) => p.gender),
        );
        check(
          'section of one tab',
          S('women-grid', women) && !S('women-grid'),
          women.d.sections.map((s) => s.key),
        );
        eq(
          'tab filters go into links',
          S('shop-by-budget', women).items[0].action.filters.gender,
          ['WOMEN', 'UNISEX'],
        );
        for (const card of S('shop-by-budget', women).items)
          eq(
            `women budget = list: ${card.label}`,
            card.productCount,
            (await get(q(card.action.filters))).b.meta.total_items,
          );
        const beauty = await get('/user/home/app?tab=BEAUTY');
        check(
          'tab of a category',
          S('new-arrivals', beauty).items.length === 2 &&
            S('shop-by-budget', beauty).items[2].action.filters.categoryId ===
              BEAUTY,
          S('new-arrivals', beauty)?.items?.length,
        );
        const kids = await get('/user/home/app?tab=KIDS');
        check(
          'a tab without products keeps only banners',
          kids.d.sections.every((s) => s.type === 'BANNER_SLIDER'),
          kids.d.sections.map((s) => s.type),
        );
        check(
          'unknown tab shows ALL',
          (await get('/user/home/app?tab=PETS')).d.selectedTab === 'ALL',
        );

        // ------------------------------------------------------------ live edits
        r = await call('patch', `/admin/banners/${hero}`, { title: '60% OFF' });
        check(
          'live banner is locked',
          r.s === 409 &&
            r.b.code === 'BANNER_IN_USE' &&
            r.b.details.usedBy[0].state === 'LIVE',
          r.b,
        );
        r = await call('delete', `/admin/banners/${hero}`);
        check(
          'live banner cannot be deleted',
          r.s === 409 && r.b.code === 'BANNER_HAS_HISTORY',
          r.b,
        );
        r = await call('patch', `/admin/banners/${hero}`, { isActive: false });
        check(
          'but it can be turned off',
          r.s === 200 && r.d.status === 'INACTIVE',
          r.b,
        );
        home = await get('/user/home/app');
        check(
          'off at once, despite the cache',
          !S('hero', home),
          home.d.sections.map((s) => s.key),
        );
        await call('patch', `/admin/banners/${hero}`, { isActive: true });
        check('and on again', Boolean(S('hero', await get('/user/home/app'))));
        r = await call('get', `/admin/collections/${manual}`);
        check(
          'collection knows where it is used',
          r.d.isLive &&
            r.d.usedBy.length === 1 &&
            r.d.usedBy[0].sectionKey === 'deal-of-the-day',
          r.d.usedBy,
        );
        check(
          'its campaign too',
          (await call('get', `/admin/campaigns/${deal}`)).d.usedBy.length === 2,
        );
        r = await call('delete', `/admin/collections/${manual}`);
        check(
          'used collection cannot be deleted',
          r.s === 409 && r.b.code === 'COLLECTION_IN_USE',
          r.b,
        );
        await call('patch', `/admin/collections/${manual}`, {
          productIds: [p2, p3],
        });
        eq(
          'collection edit is live at once',
          S('deal-of-the-day', await get('/user/home/app')).items.map(
            (p) => p.id,
          ),
          [p2, p3],
        );
        await tx.campaign.update({
          where: { id: deal },
          data: { endsAt: new Date(Date.now() - 1000) },
        });
        home = await get('/user/home/app');
        check(
          'a campaign that is over disappears',
          !S('deal-of-the-day', home) && !S('any-campaign', home),
          home.d.sections.map((s) => s.key),
        );
        check(
          'list says EXPIRED',
          (await call('get', '/admin/campaigns?status=EXPIRED')).d.campaigns
            .length === 1,
        );
        await tx.campaign.update({
          where: { id: deal },
          data: { endsAt: new Date(Date.now() + 3600e3) },
        });

        // ------------------------------------------------------------ stock & sellers
        const top = S('new-arrivals', home).items[0].id;
        await tx.$executeRawUnsafe(
          `update inventory_balances set on_hand = 0, reserved = 0 where seller_listing_id in (select l.id from seller_listings l join product_variants v on v.id=l.product_variant_id where v.catalog_product_id='${top}')`,
        );
        const all2 = await get(
          '/user/home/sections/new-arrivals/products?platform=APP&limit=50',
        );
        check(
          'sold out → gone from the section',
          !all2.d.products.some((p) => p.id === top),
        );
        const sellerRow = await tx.sellerListing.findFirstOrThrow({
          where: {
            listingStatus: 'ACTIVE',
            deletedAt: null,
            productVariant: { catalogProductId: p1 },
          },
        });
        r = await get(
          `/user/products?listingSellerId=${sellerRow.sellerId}&limit=100`,
        );
        const bySeller = await tx.$queryRawUnsafe(
          `select count(distinct v.catalog_product_id)::int n from seller_listings l join product_variants v on v.id=l.product_variant_id join catalog_products p on p.id=v.catalog_product_id where l.seller_id='${sellerRow.sellerId}' and l.listing_status='ACTIVE' and l.deleted_at is null and v.is_active and p.catalog_status='ACTIVE' and p.deleted_at is null`,
        );
        eq(
          'listingSellerId = who sells it',
          r.b.meta.total_items,
          bySeller[0].n,
        );
        const before = (await get('/user/products?limit=100')).b.meta
          .total_items;
        await tx.seller.update({
          where: { id: sellerRow.sellerId },
          data: { accountStatus: 'SUSPENDED' },
        });
        const susp = await get(
          '/user/home/sections/new-arrivals/products?platform=APP&limit=50',
        );
        check(
          'a suspended seller sells nothing',
          !susp.d.products.some((p) => p.id === p1),
        );
        eq(
          'the old list still has every product',
          (await get('/user/products?limit=100')).b.meta.total_items,
          before,
        );
        await tx.seller.update({
          where: { id: sellerRow.sellerId },
          data: { accountStatus: 'ACTIVE' },
        });

        // ------------------------------------------------------------ same-day
        r = await get('/user/home/app?deliveryType=SAME_DAY&pincode=110001');
        check(
          'same-day not served',
          r.d.delivery.status === 'UNAVAILABLE' &&
            r.d.delivery.reason === 'PINCODE_NOT_SERVED' &&
            r.d.sections.every((s) => s.type === 'BANNER_SLIDER'),
          r.d,
        );
        check(
          'same-day list needs a pincode',
          (await get('/user/products?deliveryType=SAME_DAY')).b.code ===
            'SAME_DAY_PINCODE_REQUIRED',
        );
        const node = await tx.warehouse.findFirstOrThrow({
          where: { sameDayStatus: 'APPROVED' },
        });
        await tx.warehouse.update({
          where: { id: node.id },
          data: {
            openTime: '00:00',
            closeTime: '23:59',
            sameDayCutoff: '23:58',
            sameDayHandlingMinutes: 15,
            weeklyOffDays: [],
            sameDayDailyCapacity: 5,
          },
        });
        await tx.nodeServiceArea.create({
          data: {
            warehouseId: node.id,
            pincode: '110001',
            deliveryType: 'SAME_DAY',
            tatHours: 1,
          },
        });
        await tx.inventoryBalance.create({
          data: {
            sellerListingId: sellerRow.id,
            warehouseId: node.id,
            onHand: 2,
            safetyStock: 1,
          },
        });
        const ist = new Date(Date.now() + 330 * 60e3);
        const late =
          ist.getUTCHours() * 60 + ist.getUTCMinutes() > 22 * 60 + 30;
        if (late)
          console.log(
            '  It is after 22:30 in India: the checks of an available same-day delivery are skipped.',
          );
        const sd = await get(
          '/user/home/app?deliveryType=SAME_DAY&pincode=110001',
        );
        if (!late) {
          check(
            'same-day available with a promise',
            sd.d.delivery.status === 'AVAILABLE' &&
              new Date(sd.d.delivery.promiseBy) > new Date(),
            sd.d.delivery,
          );
          const sdItems = S('new-arrivals', sd)?.items ?? [];
          check(
            'only what that warehouse has',
            sdItems.length === 1 &&
              sdItems[0].id === p1 &&
              sdItems[0].sizes.length === 1 &&
              sdItems[0].price.sellingPrice === Number(sellerRow.sellingPrice),
            sdItems,
          );
          eq(
            'same-day list = section',
            (
              await get('/user/products?deliveryType=SAME_DAY&pincode=110001')
            ).d.products.map((p) => p.id),
            [p1],
          );
          const facets = await get(
            '/user/search/filters?deliveryType=SAME_DAY&pincode=110001',
          );
          check(
            'filter counts follow',
            JSON.stringify(facets.d).includes('"count":1') &&
              !/"count":([2-9]|\d\d)/.test(JSON.stringify(facets.d)),
            facets.d,
          );
          await tx.nodeCapacity.create({
            data: {
              warehouseId: node.id,
              date: new Date(
                Date.UTC(
                  ist.getUTCFullYear(),
                  ist.getUTCMonth(),
                  ist.getUTCDate(),
                ),
              ),
              deliveryType: 'SAME_DAY',
              maxOrders: 3,
              bookedOrders: 3,
            },
          });
          check(
            'no capacity left',
            (await get('/user/home/app?deliveryType=SAME_DAY&pincode=110001')).d
              .delivery.reason === 'NO_CAPACITY',
          );
        }
        await tx.warehouse.update({
          where: { id: node.id },
          data: { sameDayCutoff: '00:01' },
        });
        check(
          'cutoff passed',
          (await get('/user/home/app?deliveryType=SAME_DAY&pincode=110001')).d
            .delivery.reason === 'CUTOFF_PASSED',
        );
        await tx.warehouse.update({
          where: { id: node.id },
          data: { weeklyOffDays: [ist.getUTCDay()] },
        });
        check(
          'closed today',
          (await get('/user/home/app?deliveryType=SAME_DAY&pincode=110001')).d
            .delivery.reason === 'CLOSED_TODAY',
        );
        const std = await get('/user/home/app?pincode=999999');
        check(
          'unserved pincode still browses',
          std.d.delivery.status === 'UNAVAILABLE' && std.d.sections.length > 4,
          std.d.delivery,
        );
        r = await call('put', A + '/delivery-settings', {
          settings: [
            {
              deliveryType: 'STANDARD',
              freeDeliveryAbove: 999,
              message: 'Delivery in 3 to 5 days',
            },
          ],
        });
        check(
          'save delivery settings',
          r.s === 200 &&
            r.d.settings.find((s) => s.deliveryType === 'STANDARD')
              .freeDeliveryAbove === 999,
          r.b,
        );
        check(
          'live at once',
          (await get('/user/home/app')).d.delivery.freeDeliveryAbove === 999,
        );

        // ------------------------------------------------------------ trending
        // A running dev server may have just done it.
        await tx.productPopularity.deleteMany();
        const scored = await app.get(PopularityService).rebuild();
        const pop = await tx.productPopularity.findMany({
          orderBy: { score: 'desc' },
        });
        check(
          'scores from wishlists and carts',
          scored === pop.length &&
            pop.length > 0 &&
            pop.every((p) => p.score > 0),
          { scored, pop },
        );
        check(
          'not rebuilt twice in a row',
          (await app.get(PopularityService).rebuild()) === null,
        );
        const trend = (
          await get(
            '/user/home/sections/trending-now/products?platform=APP&limit=50',
          )
        ).d.products;
        const buyable = pop
          .map((p) => p.productId)
          .filter((id) => trend.some((t) => t.id === id));
        eq(
          'most popular first',
          trend.slice(0, buyable.length).map((p) => p.id),
          buyable,
        );

        // ------------------------------------------------------------ versions
        r = await call('post', D.app + '/draft', {});
        check(
          'new draft copies the live version',
          r.s === 201 && r.d.number === 2 && r.d.sections.length === 9,
          r.d?.sections?.length,
        );
        rev = r.d.revision;
        draft = r.d;
        await edit(
          'hide everything but the hero',
          'patch',
          `${D.app}/sections/${sectionOf('trending-now').id}`,
          { isVisible: false },
        );
        check(
          'drafts never show',
          Boolean(S('trending-now', await get('/user/home/app'))),
        );
        r = await call('put', A + '/tabs', {
          tabs: tabs
            .filter((t) => t.key !== 'WOMEN')
            .map((t) => ({
              key: t.key,
              label: t.label,
              genders: t.genders,
              categoryIds: t.categories.map((c) => c.id),
              isActive: t.isActive,
            })),
        });
        check(
          'a tab with sections cannot be removed',
          r.s === 409 && r.b.code === 'HOME_TAB_IN_USE',
          r.b,
        );
        r = await call('post', D.app + '/schedule', {
          revision: rev,
          publishAt: new Date(Date.now() - 1000).toISOString(),
        });
        check(
          'schedule must be in the future',
          r.s === 400 && r.b.code === 'HOMEPAGE_SCHEDULE_IN_PAST',
          r.b,
        );
        r = await call('post', D.app + '/schedule', {
          revision: rev,
          publishAt: new Date(Date.now() + 1800e3).toISOString(),
        });
        check('schedule', r.s === 200 && r.d.state === 'SCHEDULED', r.b);
        check(
          'still the old one live',
          (await get('/user/home/app')).d.version === 1,
        );
        r = await call('delete', D.app + '/schedule');
        check('cancel → draft again', r.s === 200 && r.d.number === 2, r.b);
        rev = r.d.revision;
        r = await call('post', D.app + '/schedule', {
          revision: rev,
          publishAt: new Date(Date.now() + 1800e3).toISOString(),
        });
        await tx.homePageVersion.update({
          where: { id: r.d.id },
          data: { publishAt: new Date(Date.now() - 1000) },
        });
        home = await get('/user/home/app');
        check(
          'goes live by itself when the time comes',
          home.d.version === 2 && !S('trending-now', home),
          home.d.version,
        );
        r = await call('get', D.app + '/versions');
        eq(
          'version list',
          r.d.versions.map((v) => [v.number, v.state]),
          [
            [2, 'LIVE'],
            [1, 'PAST'],
          ],
        );
        const [v2, v1] = r.d.versions;
        check(
          'cannot roll back to the live one',
          (
            await call('post', D.app + '/rollback', {
              versionId: v2.id,
              reason: 'x',
            })
          ).b.code === 'HOMEPAGE_VERSION_IS_LIVE',
        );
        check(
          'rollback needs a reason',
          (await call('post', D.app + '/rollback', { versionId: v1.id })).s ===
            400,
        );
        r = await call('post', D.app + '/rollback', {
          versionId: v1.id,
          reason: 'Trending was missing',
        });
        check(
          'rollback',
          r.s === 200 && r.d.number === 3 && r.d.state === 'LIVE',
          r.b,
        );
        home = await get('/user/home/app');
        check(
          'the old arrangement is back',
          home.d.version === 3 && Boolean(S('trending-now', home)),
          home.d.version,
        );
        check(
          'with current stock',
          !S('new-arrivals', home).items.some((p) => p.id === top),
        );

        // ------------------------------------------------------------ website
        check(
          'the website never changed',
          (await get('/user/home/web')).d.version === 0,
        );
        r = await call('post', D.web + '/draft', {});
        rev = r.d.revision;
        draft = r.d;
        await edit('web hero', 'post', D.web + '/sections', {
          type: 'HERO_WITH_SIDE_BANNERS',
          key: 'hero',
        });
        const slots = ['MAIN', 'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_LEFT'];
        for (const slot of slots)
          await edit(
            'slot ' + slot,
            'post',
            `${D.web}/sections/${sectionOf('hero').id}/items`,
            { slot, bannerId: webBanner },
          );
        r = await call(
          'post',
          `${D.web}/sections/${sectionOf('hero').id}/items`,
          { revision: rev, slot: 'TOP_LEFT', bannerId: webBanner },
        );
        check(
          'a place holds one banner',
          r.s === 400 && r.b.code === 'HOMEPAGE_ITEM_LIMIT',
          r.b,
        );
        r = await call(
          'post',
          `${D.web}/sections/${sectionOf('hero').id}/items`,
          { revision: rev, bannerId: webBanner },
        );
        check(
          'a place is required',
          r.s === 400 && r.b.errors[0].field === 'slot',
          r.b,
        );
        await edit('groups', 'post', D.web + '/sections', {
          type: 'COLLECTION_GROUPS',
          key: 'groups',
        });
        for (const theme of ['pink', 'coral', 'sky']) {
          await edit(
            'group',
            'post',
            `${D.web}/sections/${sectionOf('groups').id}/items`,
            { title: 'Group ' + theme, theme, collectionId: hybrid },
          );
          const group = sectionOf('groups').items.at(-1);
          for (const c of [SAREES, TOPWEAR, FOOTWEAR, BEAUTY])
            await edit(
              'group tile',
              'post',
              `${D.web}/sections/${sectionOf('groups').id}/items`,
              { parentId: group.id, categoryId: c },
            );
        }
        const g0 = sectionOf('groups').items[0];
        await edit(
          'reorder tiles of a group',
          'patch',
          `${D.web}/sections/${sectionOf('groups').id}/items/reorder`,
          { ids: g0.children.map((c) => c.id).reverse() },
        );
        await edit('trust', 'post', D.web + '/sections', {
          type: 'TRUST_STRIP',
          key: 'trust',
        });
        r = await call(
          'post',
          `${D.web}/sections/${sectionOf('trust').id}/items`,
          { revision: rev, title: 'x', icon: 'ROCKET' },
        );
        check(
          'known icons only',
          r.s === 400 && r.b.errors[0].field === 'icon',
          r.b,
        );
        await edit(
          'trust item',
          'post',
          `${D.web}/sections/${sectionOf('trust').id}/items`,
          { title: 'Secure payments', subtitle: 'UPI and cards', icon: 'CARD' },
        );
        await edit('trending categories', 'post', D.web + '/sections', {
          type: 'TRENDING_CATEGORIES',
          key: 'trending',
          itemLimit: 4,
        });
        await edit('deal tiles', 'post', D.web + '/sections', {
          type: 'CATEGORY_DEAL_GRID',
          key: 'deals',
          campaignId: deal,
        });
        await edit(
          'deal tile',
          'post',
          `${D.web}/sections/${sectionOf('deals').id}/items`,
          {
            title: 'Everything',
            action: { type: 'SEARCH', filters: { minPrice: 1 } },
          },
        );
        await edit('brands', 'post', D.web + '/sections', {
          type: 'FEATURED_BRANDS',
          key: 'brands',
        });
        const brandOfP2 = live.data.products.find((p) => p.id === p2).brand;
        await edit(
          'brand',
          'post',
          `${D.web}/sections/${sectionOf('brands').id}/items`,
          { brandId: brandOfP2.id },
        );
        r = await call('post', D.web + '/publish', { revision: rev });
        check(
          'web: missing place blocks',
          r.s === 409 &&
            /BOTTOM_RIGHT needs exactly 1 item and has 0/.test(
              r.b.details.blockers.join(),
            ),
          r.b.details,
        );
        await edit(
          'last slot',
          'post',
          `${D.web}/sections/${sectionOf('hero').id}/items`,
          { slot: 'BOTTOM_RIGHT', bannerId: webBanner },
        );
        r = await call('post', D.web + '/publish', { revision: rev });
        check('publish web', r.s === 200, r.b);
        const web = await get('/user/home/web');
        const W = (key) => web.d.sections.find((s) => s.key === key);
        check(
          'web hero',
          W('hero').mainSlides.length === 1 &&
            W('hero').sideBanners.bottomRight.title === 'Web' &&
            !('items' in W('hero')),
          W('hero'),
        );
        check(
          'web groups',
          W('groups').groups.length === 3 &&
            W('groups').groups[0].items.length === 4 &&
            W('groups').groups[0].items[0].title === 'Personal Care' &&
            W('groups').groups[0].action.slug === 'footwear-first' &&
            W('groups').groups[0].theme === 'pink',
          W('groups')?.groups?.[0],
        );
        check(
          'web trust',
          W('trust').items[0].text === 'UPI and cards' &&
            W('trust').items[0].icon === 'CARD',
          W('trust'),
        );
        check(
          'web trending categories',
          W('trending').items.length === 4 &&
            W('trending').items.every(
              (i) => i.action.type === 'CATEGORY' && i.imageUrl,
            ),
          W('trending')?.items,
        );
        check(
          'web deal tile counts the campaign only',
          W('deals').campaign.id === deal && W('deals').items.length === 1,
          W('deals'),
        );
        check(
          'web brand',
          W('brands').items[0].title === brandOfP2.name &&
            W('brands').items[0].action.filters.brandId[0] === brandOfP2.id,
          W('brands'),
        );
        check(
          'the app did not change',
          (await get('/user/home/app')).d.version === 3,
        );

        // ------------------------------------------------------------ pickers & audit
        r = await call('get', A + '/options/product?q=shirt');
        check(
          'product picker',
          r.s === 200 &&
            r.d.options.length > 0 &&
            r.d.options[0].label &&
            r.d.options[0].imageUrl,
          r.b,
        );
        r = await call('get', A + '/options/seller');
        check(
          'seller picker shows only names',
          r.d.options.length > 0 &&
            Object.keys(r.d.options[0]).sort().join() ===
              'id,imageUrl,label,sublabel',
          r.d.options[0],
        );
        r = await call('get', A + '/options/category?q=sare');
        eq(
          'category picker shows the path',
          r.d.options[0].sublabel,
          'Apparel › Ethnic Wear › Sarees',
        );
        for (const t of ['brand', 'collection', 'campaign', 'banner'])
          check(
            'picker ' + t,
            (await call('get', `${A}/options/${t}`)).d.options.length > 0,
          );
        check(
          'unknown picker → 404',
          (await call('get', A + '/options/password')).s === 404,
        );
        const audits = await tx.adminAuditLog.groupBy({
          by: ['action'],
          where: {
            entityType: {
              in: [
                'home_page_version',
                'banner',
                'collection',
                'campaign',
                'delivery_settings',
              ],
            },
          },
          _count: true,
        });
        check(
          'changes are in the audit log',
          [
            'HOMEPAGE_PUBLISHED',
            'HOMEPAGE_SCHEDULED',
            'HOMEPAGE_ROLLED_BACK',
            'HOMEPAGE_DRAFT_CHANGED',
            'BANNER_UPDATED',
            'COLLECTION_UPDATED',
            'DELIVERY_SETTINGS_SAVED',
          ].every((a) => audits.some((x) => x.action === a)),
          audits.map((a) => a.action),
        );

        if (process.argv[2])
          fs.writeFileSync(
            process.argv[2],
            JSON.stringify({ app: home.b, web: web.b, sameDay: sd.b }, null, 2),
          );
        await app.close();
        throw ROLLBACK;
      },
      { timeout: 600000, maxWait: 20000 },
    );
  } catch (e) {
    if (e !== ROLLBACK) {
      console.error('STOPPED:', e.stack ?? e);
      process.exitCode = 1;
    }
  }
  const left =
    (await base.homePageVersion.count()) +
    (await base.banner.count()) +
    (await base.collection.count()) +
    (await base.mediaAsset.count());
  console.log(
    `${pass} passed, ${failures.length} failed; rows left behind: ${left}`,
  );
  await base.$disconnect();
  if (failures.length) process.exitCode = 1;
})();
