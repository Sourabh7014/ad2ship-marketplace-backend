/// <reference types="jest" />

import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CategoryLevel } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { validationExceptionFactory } from '@/common/validation/validation-exception.factory';
import { CreateCategoryDto } from './categories/dto/category.dto';
import { CreateDepartmentDto } from './departments/dto/department.dto';
import { CreateProductDto } from './products/dto/product.dto';
import type { PrismaService } from '@/database/prisma.service';
import { conditions } from '@/modules/user/shopping/product-search';
import { UserProductService } from '@/modules/user/shopping/product.service';
import {
  AdminCatalogActor,
  CatalogActor,
  SellerCatalogActor,
} from './auth/catalog-role';
import { Public, Roles } from './auth/roles.decorator';
import { RolesGuard } from './auth/roles.guard';
import { CategoryCatalogService } from './categories/categories.service';
import { DepartmentCatalogService } from './departments/departments.service';
import { ProductPolicy, productOwner } from './products/product.policy';
import { ProductCatalogService } from './products/products.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

// @nestjs/jwt and @nestjs/passport v12 ship ES modules only, which ts-jest (CommonJS) cannot load
// (see user-api.spec.ts). RolesGuard gets fake seller / admin JWT guards below.
jest.mock('@nestjs/jwt', () => ({
  JwtService: class {},
  JwtModule: { registerAsync: () => class {} },
}));
jest.mock('@nestjs/passport', () => ({
  AuthGuard: () => class {},
  PassportStrategy: () => class {},
  PassportModule: class {},
}));

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const asPrisma = (db: object) => db as unknown as PrismaService;

const SELLER_ID = uid(1);
const OTHER_SELLER_ID = uid(2);
const PRODUCT_ID = uid(10);

const seller: SellerCatalogActor = {
  role: 'SELLER',
  sellerId: SELLER_ID,
  userId: uid(3),
  onboardingStatus: 'APPROVED',
};
const admin: AdminCatalogActor = { role: 'ADMIN', adminId: uid(4) };

// -------------------------------------------------------------- RolesGuard

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (aud: string) =>
  `${b64({ alg: 'HS256' })}.${b64({ sub: uid(9), aud })}.sig`;

@Roles({ ADMIN: 'catalog.qc' })
class DemoController {
  @Public()
  open() {}

  @Roles({ SELLER: 'catalog.manage', ADMIN: 'catalog.qc' })
  manage() {}

  @Roles({ ADMIN: 'catalog.taxonomy.manage' })
  adminOnly() {}

  /** No decorator of its own: the class's @Roles applies. */
  inherited() {}
}

class UndecoratedController {
  forgotten() {}
}

describe('RolesGuard', () => {
  const sellerUser = {
    id: uid(3),
    permissions: ['catalog.manage'],
    seller: { id: SELLER_ID, onboardingStatusKey: 'UNDER_REVIEW' },
  };
  const adminUser = { id: uid(4), permissions: ['catalog.qc'] };

  function run(
    handler: keyof DemoController | 'forgotten',
    authorization?: string,
    users: { seller?: object; admin?: object } = {},
  ) {
    const req: Record<string, any> = {
      headers: authorization ? { authorization } : {},
    };
    const verifier = (user?: object, error?: AppError) => ({
      canActivate: jest.fn(async () => {
        if (error) throw error;
        req.user = user;
        return true;
      }),
    });
    const sellerJwt = verifier(users.seller ?? sellerUser);
    const adminJwt = verifier(users.admin ?? adminUser);
    const cls =
      handler === 'forgotten' ? UndecoratedController : DemoController;
    const ctx = {
      getHandler: () => (cls.prototype as any)[handler],
      getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const guard = new RolesGuard(
      new Reflector(),
      sellerJwt as never,
      adminJwt as never,
    );
    return { result: guard.canActivate(ctx), req, sellerJwt, adminJwt };
  }

  it('lets @Public() routes through without reading a token', async () => {
    const { result, sellerJwt, adminJwt } = run('open');
    await expect(result).resolves.toBe(true);
    expect(sellerJwt.canActivate).not.toHaveBeenCalled();
    expect(adminJwt.canActivate).not.toHaveBeenCalled();
  });

  it('closes a route that has neither @Public() nor @Roles()', async () => {
    await expect(run('forgotten').result).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('answers 401 without a token or with an unreadable one', async () => {
    await expect(run('manage').result).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      status: 401,
    });
    await expect(
      run('manage', 'Bearer not-a-jwt').result,
    ).rejects.toMatchObject({ code: 'SESSION_INVALID', status: 401 });
  });

  it('refuses shopper tokens on seller / admin routes (403)', async () => {
    const { result, sellerJwt } = run(
      'manage',
      `Bearer ${token('ad2ship-customer')}`,
    );
    await expect(result).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(sellerJwt.canActivate).not.toHaveBeenCalled();
  });

  it('verifies a seller token, then refuses it on an admin-only route (403)', async () => {
    const { result, sellerJwt } = run(
      'adminOnly',
      `Bearer ${token('ad2ship-seller')}`,
    );
    await expect(result).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(sellerJwt.canActivate).toHaveBeenCalled();
  });

  it('reports an expired token as 401 even on a route the role may not use', async () => {
    const req: Record<string, any> = {
      headers: { authorization: `Bearer ${token('ad2ship-seller')}` },
    };
    const ctx = {
      getHandler: () => DemoController.prototype.adminOnly,
      getClass: () => DemoController,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const expired = {
      canActivate: jest.fn().mockRejectedValue(new AppError('SESSION_EXPIRED')),
    };
    const guard = new RolesGuard(
      new Reflector(),
      expired as never,
      {} as never,
    );
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
      status: 401,
    });
  });

  it("needs the role's permission code", async () => {
    const { result } = run('manage', `Bearer ${token('ad2ship-seller')}`, {
      seller: { ...sellerUser, permissions: ['inventory.manage'] },
    });
    await expect(result).rejects.toMatchObject({
      code: 'FORBIDDEN',
      details: { missingPermissions: ['catalog.manage'] },
    });
  });

  it('sets request.catalogActor for a seller and for an admin', async () => {
    const asSeller = run('manage', `Bearer ${token('ad2ship-seller')}`);
    await expect(asSeller.result).resolves.toBe(true);
    expect(asSeller.req.catalogActor).toEqual({
      role: 'SELLER',
      sellerId: SELLER_ID,
      userId: uid(3),
      onboardingStatus: 'UNDER_REVIEW',
    });

    const asAdmin = run('manage', `Bearer ${token('ad2ship-admin')}`);
    await expect(asAdmin.result).resolves.toBe(true);
    expect(asAdmin.req.catalogActor).toEqual({
      role: 'ADMIN',
      adminId: uid(4),
    });
    expect(asAdmin.sellerJwt.canActivate).not.toHaveBeenCalled();
  });

  it("falls back to the class's @Roles() for a handler without its own", async () => {
    await expect(
      run('inherited', `Bearer ${token('ad2ship-seller')}`).result,
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      run('inherited', `Bearer ${token('ad2ship-admin')}`).result,
    ).resolves.toBe(true);
  });
});

// ------------------------------------------------------- ownership policy

describe('productOwner / ProductPolicy', () => {
  it('lets a seller change only their own product (403 otherwise)', () => {
    expect(productOwner(seller, SELLER_ID)).toEqual({
      sellerId: SELLER_ID,
      userId: seller.userId,
    });
    expect(() => productOwner(seller, OTHER_SELLER_ID)).toThrow(
      expect.objectContaining({ code: 'PRODUCT_NOT_OWNER', status: 403 }),
    );
    expect(() => productOwner(seller, null)).toThrow(
      expect.objectContaining({ code: 'PRODUCT_NOT_OWNER' }),
    );
  });

  it("lets an admin change any seller's product, acting as its owner", () => {
    expect(productOwner(admin, OTHER_SELLER_ID)).toEqual({
      sellerId: OTHER_SELLER_ID,
      userId: admin.adminId,
    });
    expect(() => productOwner(admin, null)).toThrow(
      expect.objectContaining({ code: 'PRODUCT_WITHOUT_SELLER', status: 409 }),
    );
  });

  it('allows only approved sellers to create', () => {
    const policy = new ProductPolicy(asPrisma({}));
    expect(() =>
      policy.assertCanCreate({ ...seller, onboardingStatus: 'UNDER_REVIEW' }),
    ).toThrow(
      expect.objectContaining({
        code: 'PRODUCT_SELLER_NOT_APPROVED',
        status: 403,
      }),
    );
    expect(policy.assertCanCreate(seller)).toEqual({
      sellerId: SELLER_ID,
      userId: seller.userId,
    });
  });

  it('answers 404 for a missing or deleted product', async () => {
    const db = {
      catalogProduct: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    await expect(
      new ProductPolicy(asPrisma(db)).assertCanModify(admin, PRODUCT_ID),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND', status: 404 });
    expect(db.catalogProduct.findFirst).toHaveBeenCalledWith({
      where: { id: PRODUCT_ID, deletedAt: null },
      select: { createdBySellerId: true },
    });
  });
});

// ----------------------------------------------------- ProductCatalogService

describe('ProductCatalogService', () => {
  function setup(ownerSellerId: string | null = SELLER_ID) {
    const db = {
      catalogProduct: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ createdBySellerId: ownerSellerId }),
      },
    };
    const shop = { list: jest.fn().mockResolvedValue({ data: [], meta: {} }) };
    const sellerProducts = {
      list: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      create: jest.fn().mockResolvedValue({ id: PRODUCT_ID }),
      update: jest.fn().mockResolvedValue({ id: PRODUCT_ID, view: 'seller' }),
      remove: jest.fn().mockResolvedValue({ id: PRODUCT_ID }),
    };
    const adminProducts = {
      list: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      detail: jest.fn().mockResolvedValue({ id: PRODUCT_ID, view: 'admin' }),
    };
    const audit = { record: jest.fn() };
    const service = new ProductCatalogService(
      new ProductPolicy(asPrisma(db)),
      shop as never,
      sellerProducts as never,
      adminProducts as never,
      audit as never,
    );
    return { service, shop, sellerProducts, adminProducts, audit };
  }

  const dto = { title: 'New title' };

  it('a seller updates their own product, with no admin audit row', async () => {
    const { service, sellerProducts, audit } = setup();
    await expect(service.update(seller, PRODUCT_ID, dto)).resolves.toEqual({
      role: 'SELLER',
      data: { id: PRODUCT_ID, view: 'seller' },
    });
    expect(sellerProducts.update).toHaveBeenCalledWith(
      { sellerId: SELLER_ID, userId: seller.userId },
      PRODUCT_ID,
      dto,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("a seller cannot update or delete another seller's product", async () => {
    const { service, sellerProducts } = setup(OTHER_SELLER_ID);
    await expect(service.update(seller, PRODUCT_ID, dto)).rejects.toMatchObject(
      { code: 'PRODUCT_NOT_OWNER' },
    );
    await expect(service.remove(seller, PRODUCT_ID)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_OWNER',
    });
    expect(sellerProducts.update).not.toHaveBeenCalled();
    expect(sellerProducts.remove).not.toHaveBeenCalled();
  });

  it("an admin updates any seller's product as its owner, logged in the audit log", async () => {
    const { service, sellerProducts, audit } = setup(OTHER_SELLER_ID);
    await expect(service.update(admin, PRODUCT_ID, dto)).resolves.toEqual({
      role: 'ADMIN',
      data: { id: PRODUCT_ID, view: 'admin' },
    });
    expect(sellerProducts.update).toHaveBeenCalledWith(
      { sellerId: OTHER_SELLER_ID, userId: admin.adminId },
      PRODUCT_ID,
      dto,
    );
    expect(audit.record).toHaveBeenCalledWith(
      { userId: admin.adminId },
      expect.objectContaining({
        action: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: PRODUCT_ID,
      }),
    );
  });

  it('an admin delete is a soft delete for the owner, logged in the audit log', async () => {
    const { service, sellerProducts, audit } = setup(OTHER_SELLER_ID);
    await service.remove(admin, PRODUCT_ID);
    expect(sellerProducts.remove).toHaveBeenCalledWith(
      { sellerId: OTHER_SELLER_ID, userId: admin.adminId },
      PRODUCT_ID,
    );
    expect(audit.record).toHaveBeenCalledWith(
      { userId: admin.adminId },
      expect.objectContaining({ action: 'PRODUCT_DELETED' }),
    );
  });

  it('creates for the seller in the token only, once approved', async () => {
    const { service, sellerProducts } = setup();
    const body = { title: 'Tee', sellerId: OTHER_SELLER_ID } as never;
    await service.create(seller, body);
    expect(sellerProducts.create).toHaveBeenCalledWith(
      { sellerId: SELLER_ID, userId: seller.userId },
      body,
    );
    expect(() =>
      service.create({ ...seller, onboardingStatus: 'DRAFT' }, body),
    ).toThrow(expect.objectContaining({ code: 'PRODUCT_SELLER_NOT_APPROVED' }));
    expect(() => service.create(admin as CatalogActor, body)).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
    expect(sellerProducts.create).toHaveBeenCalledTimes(1);
  });

  it('/products/mine: sellers always get their own list, admins may pick a seller', async () => {
    const { service, sellerProducts, adminProducts } = setup();
    await service.listManaged(seller, {
      sellerId: OTHER_SELLER_ID,
      search: 'tee',
    });
    expect(sellerProducts.list).toHaveBeenCalledWith(
      SELLER_ID,
      expect.objectContaining({ search: 'tee', limit: 20 }),
    );
    await service.listManaged(admin, {
      sellerId: OTHER_SELLER_ID,
      search: 'tee',
    });
    expect(adminProducts.list).toHaveBeenCalledWith(
      expect.objectContaining({ sellerId: OTHER_SELLER_ID, q: 'tee' }),
    );
  });

  it('the public list passes the seller and department filters to the shop query', async () => {
    const { service, shop } = setup();
    const query = { sellerId: SELLER_ID, departmentId: uid(50), limit: 5 };
    await service.listPublic(query);
    expect(shop.list).toHaveBeenCalledWith(query, {
      sellerId: SELLER_ID,
      departmentId: uid(50),
    });
  });
});

// ------------------------------------------------- shop list: scope filters

describe('shop list scope (sellerId / departmentId)', () => {
  it('adds the seller condition to the product query', () => {
    const sql = conditions({ terms: [], sellerIds: [SELLER_ID] })
      .map((s) => ({ text: s.sql, values: s.values }))
      .find((s) => s.text.includes('created_by_seller_id'));
    expect(sql?.values).toEqual([[SELLER_ID]]);
  });

  it('a category inside a department → only the categories in both', async () => {
    const db = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ total: 0 }]),
    };
    const service = new UserProductService(asPrisma(db));
    const tree = jest
      .spyOn(service, 'categoryTree')
      .mockImplementation(async (_id, asDepartment) =>
        asDepartment ? [uid(1), uid(2)] : [uid(2), uid(3)],
      );
    await service.list({ categoryId: uid(20) }, { departmentId: uid(21) });
    expect(tree).toHaveBeenCalledWith(uid(21), true);
    const pageSql = db.$queryRaw.mock.calls[0][0];
    expect(pageSql.values).toContainEqual([uid(2)]);
  });

  it('a department id that is not a main category → DEPARTMENT_NOT_FOUND', async () => {
    const db = { category: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(
      new UserProductService(asPrisma(db)).categoryTree(uid(5), true),
    ).rejects.toMatchObject({ code: 'DEPARTMENT_NOT_FOUND', status: 404 });
    expect(db.category.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ level: CategoryLevel.MASTER }),
      }),
    );
  });
});

// ------------------------------------------------ categories / departments

describe('categories and departments', () => {
  const taxonomy = () => ({
    updateCategory: jest.fn().mockResolvedValue({ id: uid(7) }),
    deleteCategory: jest.fn().mockResolvedValue({ id: uid(7) }),
  });

  it('/categories/:id writes refuse a department (404) and vice versa', async () => {
    const db = { category: { findFirst: jest.fn().mockResolvedValue(null) } };
    const tax = taxonomy();
    const categories = new CategoryCatalogService(asPrisma(db), tax as never);
    const departments = new DepartmentCatalogService(
      asPrisma(db),
      tax as never,
    );

    await expect(
      categories.update({ userId: admin.adminId }, uid(7), {}),
    ).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
    await expect(
      departments.remove({ userId: admin.adminId }, uid(7)),
    ).rejects.toMatchObject({ code: 'DEPARTMENT_NOT_FOUND', status: 404 });
    expect(tax.updateCategory).not.toHaveBeenCalled();
    expect(tax.deleteCategory).not.toHaveBeenCalled();
    expect(db.category.findFirst).toHaveBeenNthCalledWith(1, {
      where: { id: uid(7), level: { in: ['SUB', 'ARTICLE_TYPE'] } },
      select: { id: true },
    });
  });

  it('lists categories of a department, leaving out branches that are off', async () => {
    const db = {
      category: {
        findFirst: jest.fn().mockResolvedValue({ path: 'apparel' }),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ path: 'apparel/ethnic' }]) // inactive
          .mockResolvedValueOnce([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    await new CategoryCatalogService(asPrisma(db), {} as never).list({
      departmentId: uid(8),
    });
    expect(db.category.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        isActive: true,
        level: { in: ['SUB', 'ARTICLE_TYPE'] },
        AND: [
          { NOT: { path: { startsWith: 'apparel/ethnic/' } } },
          { path: { startsWith: 'apparel/' } },
        ],
      }),
    });
  });

  it('a category under a parent that is off is not found', async () => {
    const db = {
      category: {
        findFirst: jest.fn().mockResolvedValue({
          id: uid(9),
          path: 'apparel/ethnic/kurtas',
          children: [],
        }),
        findMany: jest.fn().mockResolvedValue([
          { slug: 'apparel', isActive: true },
          { slug: 'ethnic', isActive: false },
        ]),
      },
    };
    await expect(
      new CategoryCatalogService(asPrisma(db), {} as never).detail(uid(9)),
    ).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
  });
});

// ------------------------------------------------------ request bodies

describe('request bodies (global ValidationPipe options)', () => {
  // As in main.ts: unknown fields are dropped, so sellerId / role can never be injected.
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: false,
    exceptionFactory: validationExceptionFactory,
  });
  const body = (metatype: new () => object, value: object) =>
    pipe.transform(value, { type: 'body', metatype });

  it('drops sellerId and role from a product body', async () => {
    const dto = await body(CreateProductDto, {
      brandId: uid(20),
      categoryId: uid(30),
      title: 'Cotton tee',
      gender: 'men',
      baseColour: 'Navy',
      manufacturerDetails: 'Acme Apparel, Jaipur',
      sellerId: OTHER_SELLER_ID,
      createdBySellerId: OTHER_SELLER_ID,
      role: 'ADMIN',
    });
    expect(dto).toEqual(
      expect.objectContaining({ title: 'Cotton tee', gender: 'MEN' }),
    );
    expect(dto).not.toHaveProperty('sellerId');
    expect(dto).not.toHaveProperty('createdBySellerId');
    expect(dto).not.toHaveProperty('role');
  });

  it('a category needs a parent; a department drops one', async () => {
    await expect(
      body(CreateCategoryDto, { name: 'Kurtas' }),
    ).rejects.toMatchObject({
      response: {
        code: 'VALIDATION_FAILED',
        errors: [expect.objectContaining({ field: 'parentId' })],
      },
    });
    await expect(
      body(CreateCategoryDto, { name: 'K', parentId: uid(1) }),
    ).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'name' })] },
    });

    const department = await body(CreateDepartmentDto, {
      name: '  Home  ',
      parentId: uid(1),
      sortOrder: '3',
    });
    expect(department).toEqual(
      expect.objectContaining({ name: 'Home', sortOrder: 3 }),
    );
    expect(department).not.toHaveProperty('parentId');
  });
});
