/**
 * Product groups and bulk publish over HTTP, on a real PostgreSQL: the grouping SQL, the routes,
 * the seller / admin guards, and two bulk publishes at the same moment. Mocks cannot show these.
 *
 *   CATALOG_TEST_DATABASE_URL=postgresql://…@localhost:5432/ad2ship_catalog_test pnpm test:catalog
 *
 * Needs a throw-away database with all migrations applied; it makes neither. It refuses to run
 * unless the database is on this computer and named ad2ship_catalog_test or
 * ad2ship_checkout_test (optionally with a _YYYYMMDD suffix), never reads DATABASE_URL or .env,
 * and leaves its made-up rows there (each run uses its own sellers, so runs do not mix).
 */
const path = require('path');
const { randomBytes } = require('crypto');

const stop = (why) => {
  console.error(`Not running: ${why}`);
  process.exit(1);
};
const target = process.env.CATALOG_TEST_DATABASE_URL;
if (!target) stop('CATALOG_TEST_DATABASE_URL is not set.');
let url;
try {
  url = new URL(target);
} catch {
  stop('CATALOG_TEST_DATABASE_URL is not a URL.');
}
const dbName = decodeURIComponent(url.pathname.slice(1));
if (!['localhost', '127.0.0.1'].includes(url.hostname))
  stop('the database is not on this computer.');
if (
  !/^ad2ship_(?:catalog|checkout)_test(?:_[0-9]{8})?$/.test(dbName) ||
  url.searchParams.has('host')
)
  stop('expected a local ad2ship_catalog_test or ad2ship_checkout_test database.');

process.chdir(__dirname); // no .env here
const JWT_SECRET = randomBytes(32).toString('hex');
Object.assign(process.env, {
  NODE_ENV: 'test',
  PAYMENT_MODE: 'disabled',
  OTP_DEV_MODE: 'false',
  DATABASE_URL: url.toString(),
  JWT_SECRET,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
});

const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const { SchedulerRegistry } = require('@nestjs/schedule');
const { JwtService } = require('@nestjs/jwt');
const request = require('supertest');
const B = path.join(__dirname, '..', 'build', 'openapi', 'src') + path.sep;
const load = (file) => require(B + file.split('/').join(path.sep));
const { AppModule } = load('app.module');
const { PrismaService } = load('database/prisma.service');
const { TransformInterceptor } = load('common/interceptors/transform.interceptor');
const { HttpExceptionFilter } = load('common/filters/http-exception.filter');
const { validationExceptionFactory } = load('common/validation/validation-exception.factory');
const { hashToken } = load('modules/user/auth/auth.service');
const {
  JWT_ISSUER,
  SELLER_JWT_AUDIENCE,
  ADMIN_JWT_AUDIENCE,
} = load('common/auth/jwt.constants');

// ------------------------------------------------------------------- checks

let pass = 0;
const failures = [];
const check = (name, ok, extra) => {
  if (ok) return void pass++;
  failures.push(name);
  console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900));
};
const eq = (name, got, want) =>
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

/** Different in every run, so the script can run again on the same database. */
const RUN = randomBytes(4).toString('hex').toUpperCase();

(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalInterceptors(new TransformInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.init();
  // No timers: this script only reads and publishes catalog rows.
  const scheduler = app.get(SchedulerRegistry);
  for (const name of scheduler.getCronJobs().keys()) scheduler.deleteCronJob(name);

  const prisma = app.get(PrismaService);
  const [{ name: connected } = {}] = await prisma.$queryRaw`
    SELECT current_database() AS name
    WHERE inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet)`;
  if (connected !== dbName) stop(`connected to "${connected}", not to "${dbName}".`);

  const http = request(app.getHttpServer());
  const jwt = new JwtService({ secret: JWT_SECRET });

  // ---------------------------------------------------------------- fixtures

  const permission = (model, code) =>
    prisma[model].upsert({ where: { code }, update: {}, create: { code } });
  const sellerRole = await prisma.sellerRole.create({
    data: { code: `T${RUN}`, name: 'Catalog test' },
  });
  await prisma.sellerRolePermission.create({
    data: {
      roleId: sellerRole.id,
      permissionId: (await permission('sellerPermission', 'catalog.manage')).id,
    },
  });
  const adminRole = await prisma.adminRole.create({
    data: { code: `T${RUN}`, name: 'Catalog test' },
  });
  await prisma.adminRolePermission.create({
    data: {
      roleId: adminRole.id,
      permissionId: (await permission('adminPermission', 'catalog.qc')).id,
    },
  });
  const master = await prisma.category.create({
    data: { level: 'MASTER', name: `Apparel ${RUN}`, slug: `apparel-${RUN}`, path: `apparel-${RUN}` },
  });
  const type = await prisma.category.create({
    data: {
      parentId: master.id,
      level: 'ARTICLE_TYPE',
      name: `Kurtas ${RUN}`,
      slug: `kurtas-${RUN}`,
      path: `apparel-${RUN}/kurtas-${RUN}`,
    },
  });
  const brand = await prisma.brand.create({
    data: { name: `Brand ${RUN}`, slug: `brand-${RUN}` },
  });

  const sellerToken = async (tag) => {
    const seller = await prisma.seller.create({
      data: {
        legalName: `Shop ${tag} ${RUN} Pvt Ltd`,
        displayName: `Shop ${tag} ${RUN}`,
        slug: `shop-${tag}-${RUN}`.toLowerCase(),
        email: `${tag}-${RUN}@example.invalid`.toLowerCase(),
        phone: '9000000000',
        onboardingStatus: 'APPROVED',
        sellerBrands: { create: { brandId: brand.id, approvalStatus: 'APPROVED' } },
        sellerCategories: { create: { categoryId: master.id, approvalStatus: 'APPROVED' } },
      },
    });
    const user = await prisma.sellerUser.create({
      data: {
        sellerId: seller.id,
        roleId: sellerRole.id,
        name: 'Owner',
        email: `owner-${tag}-${RUN}@example.invalid`.toLowerCase(),
        password: '-',
      },
    });
    const token = await jwt.signAsync(
      { sub: user.id, email: user.email, sellerId: seller.id },
      { audience: SELLER_JWT_AUDIENCE, issuer: JWT_ISSUER, expiresIn: '1h' },
    );
    return { seller, auth: `Bearer ${token}` };
  };
  const A = await sellerToken('a');
  const B = await sellerToken('b');

  const admin = await prisma.admin.create({
    data: { roleId: adminRole.id, name: 'Catalog Test', email: `admin-${RUN}@example.invalid`.toLowerCase(), password: '-' },
  });
  const adminToken = await jwt.signAsync(
    { sub: admin.id },
    { audience: ADMIN_JWT_AUDIENCE, issuer: JWT_ISSUER, expiresIn: '1h' },
  );
  await prisma.refreshToken.create({
    data: { adminId: admin.id, tokenHash: hashToken(adminToken), expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const adminAuth = `Bearer ${adminToken}`;

  let n = 0;
  /** A product of `owner` with sizes and that owner's listings; `image: false` leaves it incomplete. */
  const make = async (owner, { title, colour, code = null, status = 'DRAFT', image = true, sizes }) => {
    const id = `${RUN}-${++n}`;
    const product = await prisma.catalogProduct.create({
      data: {
        brandId: brand.id,
        categoryId: type.id,
        createdBySellerId: owner.seller.id,
        styleGroupCode: code,
        title: `${title} ${RUN}`,
        gender: 'MEN',
        baseColour: colour,
        hsnCode: '61099098',
        manufacturerDetails: 'Test',
        catalogStatus: status,
        firstPublishedAt: status === 'ACTIVE' ? new Date() : null,
        ...(image ? { media: { create: { fileKey: `test/${id}.jpg` } } } : {}),
      },
    });
    const listings = {};
    for (const [i, s] of sizes.entries()) {
      const variant = await prisma.productVariant.create({
        data: {
          catalogProductId: product.id,
          variantCode: `V-${id}-${s.size}`,
          size: s.size,
          sizeSortOrder: i,
          isActive: s.isActive ?? true,
        },
      });
      if (s.listing === false) continue;
      listings[s.size] = await prisma.sellerListing.create({
        data: {
          sellerId: owner.seller.id,
          productVariantId: variant.id,
          sellerSku: `SKU-${id}-${s.size}`,
          mrp: '999.00',
          sellingPrice: '799.00',
          listingStatus: s.status ?? 'DRAFT',
        },
      });
    }
    return { ...product, listings };
  };

  const G = `G-${RUN}`;
  const red = await make(A, { title: 'Kurta', colour: 'Red', code: G, sizes: [{ size: 'S' }, { size: 'M' }, { size: 'L' }] });
  const blue = await make(A, { title: 'Kurta', colour: 'Blue', code: G, image: false, sizes: [{ size: 'S' }, { size: 'M' }] });
  const shirtA = await make(A, { title: 'Linen Shirt', colour: 'White', code: `A-${RUN}`, status: 'ACTIVE', sizes: [{ size: 'M', status: 'ACTIVE' }] });
  const shirtB = await make(A, {
    title: 'Linen Shirt',
    colour: 'White',
    code: `B-${RUN}`,
    status: 'ACTIVE',
    sizes: [{ size: 'M', isActive: false }, { size: 'L' }],
  });
  const loose = await make(A, { title: 'Stole', colour: 'Green', sizes: [{ size: 'Free', listing: false }] });
  const legacy = await make(A, { title: 'Scarf', colour: 'Pink', code: 'legacy code', sizes: [{ size: 'Free' }] });
  const theirs = await make(B, { title: 'Kurta', colour: 'Red', code: G, sizes: [{ size: 'M' }] });

  const get = (auth, url) => http.get(url).set('Authorization', auth);
  const post = (auth, url, body) => http.post(url).set('Authorization', auth).send(body);
  const groupOf = (groups, productId) => groups.find((g) => g.products.some((p) => p.id === productId));

  // ------------------------------------------------------- seller: grouped list

  {
    const res = await get(A.auth, '/seller/products/groups?limit=100');
    eq('seller groups: route answers (not read as an :id)', res.status, 200);
    const { groups, totals } = res.body.data;
    eq('seller groups: one row per design (5, not 6 products or 10 sizes)', res.body.meta.total_items, 5);
    eq('seller groups: totals count groups, products, sizes and listings apart', totals && {
      groups: totals.groups, products: totals.products, variants: totals.variants, listings: totals.listings,
    }, { groups: 5, products: 6, variants: 10, listings: 9 });
    const kurta = groupOf(groups, red.id);
    eq('seller groups: two colours with one style group code are one row', kurta?.products.map((p) => p.baseColour), ['Red', 'Blue']);
    eq('seller groups: S, M and L under the colour, once', kurta?.products[0].sizes.map((s) => s.size), ['S', 'M', 'L']);
    check('seller groups: same title, different codes stay apart', groupOf(groups, shirtA.id)?.key !== groupOf(groups, shirtB.id)?.key);
    check('seller groups: an old-format code is a group of its own', groupOf(groups, legacy.id)?.productCount === 1 && groupOf(groups, legacy.id)?.styleGroupCode === null);
    check("seller groups: another seller's product with the same code is not shown", !groupOf(groups, theirs.id));
    eq('seller groups: a size without a listing is shown as such', groupOf(groups, loose.id)?.sizesWithoutListing, 1);

    const drafts = await get(A.auth, '/seller/products/groups?status=DRAFT&limit=100');
    eq('seller groups: the Drafts filter counts draft designs', drafts.body.meta.total_items, 3);

    const paged = await get(A.auth, '/seller/products/groups?limit=2&page=3');
    eq('seller groups: pages are pages of groups', [paged.body.meta.total_pages, paged.body.data.groups.length], [3, 1]);

    const mine = await get(A.auth, '/products/mine?limit=100');
    eq('existing GET /products/mine still lists one row per product', mine.body.meta?.total_items, 6);

    const byProduct = await get(A.auth, '/seller/listings/by-product?limit=100');
    eq('seller listings by product: products and listings counted apart', [byProduct.status, byProduct.body.meta?.total_items, byProduct.body.data?.listingCount], [200, 5, 9]);
  }

  // ------------------------------------------------------- admin: grouped list

  {
    const forA = await get(adminAuth, `/admin/catalog/products/groups?sellerId=${A.seller.id}&limit=100`);
    eq('admin groups: route answers (not read as an :id)', forA.status, 200);
    eq('admin groups: ?sellerId returns only that seller', [...new Set(forA.body.data.groups.map((g) => g.seller?.id))], [A.seller.id]);
    eq('admin groups: same counts as the seller sees', forA.body.meta.total_items, 5);

    const all = await get(adminAuth, `/admin/catalog/products/groups?q=${RUN}&limit=100`);
    const withG = all.body.data.groups.filter((g) => g.styleGroupCode === G);
    eq("admin groups: the same code at two sellers is two rows, one per seller", withG.map((g) => g.seller.id).sort(), [A.seller.id, B.seller.id].sort());
    eq('admin groups: totals count sellers too', [all.body.meta.total_items, all.body.data.totals.sellers], [6, 2]);

    const asSeller = await get(A.auth, '/admin/catalog/products/groups');
    check('admin groups: a seller token is refused', asSeller.status === 401 || asSeller.status === 403, asSeller.status);
    const noBulk = await post(adminAuth, '/seller/products/bulk-publish', { scope: 'SELECTED', productIds: [red.id] });
    check('bulk publish: an admin token is refused (sellers publish)', noBulk.status === 401 || noBulk.status === 403, noBulk.status);
  }

  // ------------------------------------------------------- bulk publish

  const statusOf = async (id) => (await prisma.catalogProduct.findUnique({ where: { id } })).catalogStatus;
  const listingStatus = async (l) => (await prisma.sellerListing.findUnique({ where: { id: l.id } })).listingStatus;

  {
    const body = { scope: 'SELECTED', productIds: [red.id, blue.id, theirs.id], sellerId: B.seller.id };
    const res = await post(A.auth, '/seller/products/bulk-publish', body);
    eq('bulk publish: partial success answers 200', res.status, 200);
    const [r, b, t] = res.body.data.items;
    eq('bulk publish: outcome is PARTIAL', res.body.data.outcome, 'PARTIAL');
    eq('bulk publish: the ready colour and its sizes go live', [r.result, ...r.sizes.map((s) => s.result)], ['PUBLISHED', 'PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
    eq('bulk publish: the incomplete colour says what it lacks', [b.result, b.code, b.blockers], ['BLOCKED', 'PRODUCT_INCOMPLETE', ['at least one image']]);
    eq("bulk publish: the incomplete colour's listings are not tried", b.sizes.map((s) => s.code), ['LISTING_PRODUCT_NOT_LIVE', 'LISTING_PRODUCT_NOT_LIVE']);
    eq("bulk publish: another seller's product is not found (sellerId in the body ignored)", [t.result, t.code], ['BLOCKED', 'PRODUCT_NOT_FOUND']);
    eq('bulk publish: database matches the answer', [await statusOf(red.id), await statusOf(blue.id), await statusOf(theirs.id)], ['ACTIVE', 'DRAFT', 'DRAFT']);
    eq("bulk publish: the other seller's listing is untouched", await listingStatus(theirs.listings.M), 'DRAFT');

    const again = await post(A.auth, '/seller/products/bulk-publish', body);
    const [r2] = again.body.data.items;
    eq('bulk publish again: already live, nothing changed twice', [r2.result, ...r2.sizes.map((s) => s.result)], ['ALREADY_LIVE', 'ALREADY_LIVE', 'ALREADY_LIVE', 'ALREADY_LIVE']);
    eq('bulk publish again: counts', [again.body.data.products.PUBLISHED, again.body.data.listings.PUBLISHED, again.body.data.listings.ALREADY_LIVE], [0, 0, 3]);
  }

  {
    const res = await post(A.auth, '/seller/products/bulk-publish', { scope: 'SELECTED', productIds: [shirtB.id] });
    const [item] = res.body.data.items;
    eq('bulk publish: a turned-off size is blocked, the other size still goes live', item.sizes.map((s) => [s.size, s.result, s.code]), [
      ['M', 'BLOCKED', 'VARIANT_INACTIVE'],
      ['L', 'PUBLISHED', null],
    ]);
  }

  {
    const filter = { status: 'DRAFT', search: RUN };
    const list = await get(A.auth, `/seller/products/groups?status=DRAFT&search=${RUN}&limit=1`);
    const shown = list.body.meta.total_items;
    const stale = await post(A.auth, '/seller/products/bulk-publish', { scope: 'FILTER', filter, expectedGroupCount: shown + 1 });
    eq('bulk publish by filter: a changed list publishes nothing', [stale.status, stale.body.code], [409, 'BULK_SCOPE_CHANGED']);
    eq('bulk publish by filter: still drafts after the refusal', [await statusOf(loose.id), await statusOf(legacy.id)], ['DRAFT', 'DRAFT']);
    const res = await post(A.auth, '/seller/products/bulk-publish', { scope: 'FILTER', filter, expectedGroupCount: shown });
    eq('bulk publish by filter: every match, not one page', res.body.data.items.map((i) => i.productId).sort(), [blue.id, loose.id, legacy.id].sort());
    eq('bulk publish by filter: results', [await statusOf(loose.id), await statusOf(legacy.id), await statusOf(blue.id)], ['ACTIVE', 'ACTIVE', 'DRAFT']);
    eq("bulk publish by filter: never another seller's", await statusOf(theirs.id), 'DRAFT');
  }

  {
    const fresh = await make(A, { title: 'Dupatta', colour: 'Gold', sizes: [{ size: 'S' }, { size: 'M' }] });
    const body = { scope: 'SELECTED', productIds: [fresh.id] };
    const both = await Promise.all([1, 2].map(() => post(A.auth, '/seller/products/bulk-publish', body)));
    const items = both.map((res) => res.body.data?.items?.[0]);
    const published = (pick) => items.filter((i) => i && pick(i) === 'PUBLISHED').length;
    eq('two bulk publishes at once: both answer 200', both.map((r) => r.status), [200, 200]);
    eq('two bulk publishes at once: the product goes live once', published((i) => i.result), 1);
    eq('two bulk publishes at once: each listing goes live once', [0, 1].map((k) => published((i) => i.sizes[k].result)), [1, 1]);
    eq('two bulk publishes at once: final state', [await statusOf(fresh.id), await listingStatus(fresh.listings.S), await listingStatus(fresh.listings.M)], ['ACTIVE', 'ACTIVE', 'ACTIVE']);
  }

  // ------------------------------------------------------- single routes still work

  {
    const paused = await post(A.auth, `/seller/listings/${red.listings.S.id}/status`, { status: 'PAUSED' });
    eq('POST /seller/listings/:id/status still pauses one listing', [paused.status, await listingStatus(red.listings.S)], [200, 'PAUSED']);
    const drafted = await post(A.auth, `/seller/products/${red.id}/status`, { status: 'DRAFT' });
    eq('POST /seller/products/:id/status still moves one product', [drafted.status, await statusOf(red.id)], [200, 'DRAFT']);
    const blocked = await post(A.auth, `/seller/listings/${red.listings.S.id}/status`, { status: 'ACTIVE' });
    eq('a listing of a draft product still cannot go live alone', [blocked.status, blocked.body.code], [409, 'LISTING_PRODUCT_NOT_LIVE']);
    const foreign = await post(A.auth, `/seller/listings/${theirs.listings.M.id}/status`, { status: 'ACTIVE' });
    eq("a seller still cannot change another seller's listing", [foreign.status, foreign.body.code], [404, 'LISTING_NOT_FOUND']);
  }

  await app.close();
  console.log(`\n${pass} checks passed, ${failures.length} failed.`);
  if (failures.length) console.log('Failed:\n - ' + failures.join('\n - '));
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
