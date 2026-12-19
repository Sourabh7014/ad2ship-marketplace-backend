import { Injectable } from '@nestjs/common';
import { AppError } from '@/common/messages/app-error';
import { CatalogProductsService } from '@/modules/admin/catalog/catalog-products.service';
import { AdminAuditService } from '@/modules/admin/audit/admin-audit.service';
import { ProductsService } from '@/modules/seller/products/products.service';
import { UserProductService } from '@/modules/user/shopping/product.service';
import { CatalogActor, CatalogRole } from '../auth/catalog-role';
import {
  CreateProductDto,
  ManagedProductListQueryDto,
  PublicProductListQueryDto,
  UpdateProductDto,
} from './dto/product.dto';
import { ProductPolicy } from './product.policy';

/** An updated product in the shape of the caller's panel (seller or admin resource). */
export type UpdatedProduct =
  | {
      role: typeof CatalogRole.SELLER;
      data: Awaited<ReturnType<ProductsService['update']>>;
    }
  | {
      role: typeof CatalogRole.ADMIN;
      data: Awaited<ReturnType<CatalogProductsService['detail']>>;
    };

/**
 * The shared /products routes. No queries of its own: buyers' reads go to the shop service
 * (/user/products), sellers' work to the seller product service (/seller/products), admins'
 * reads to the admin catalog service — so every panel keeps the same rules. ProductPolicy
 * decides who may change what.
 */
@Injectable()
export class ProductCatalogService {
  constructor(
    private readonly policy: ProductPolicy,
    private readonly shop: UserProductService,
    private readonly sellerProducts: ProductsService,
    private readonly adminProducts: CatalogProductsService,
    private readonly audit: AdminAuditService,
  ) {}

  /** Live products only (ACTIVE, not deleted). */
  listPublic(query: PublicProductListQueryDto) {
    return this.shop.list(query, {
      sellerId: query.sellerId,
      departmentId: query.departmentId,
    });
  }

  /** A product that is not live answers 404. */
  detailPublic(id: string) {
    return this.shop.detail(id);
  }

  /** Sellers: their own products in every status. Admins: every seller's (?sellerId narrows). */
  async listManaged(actor: CatalogActor, query: ManagedProductListQueryDto) {
    const { status, categoryId, brandId, gender, search, page } = query;
    const limit = query.limit ?? 20;
    if (actor.role === CatalogRole.SELLER) {
      const result = await this.sellerProducts.list(actor.sellerId, {
        status,
        categoryId,
        brandId,
        gender,
        search,
        page,
        limit,
      });
      return { role: actor.role, ...result } as const;
    }
    const result = await this.adminProducts.list({
      status,
      q: search,
      sellerId: query.sellerId,
      categoryId,
      brandId,
      gender,
      page,
      limit,
    });
    return { role: actor.role, ...result } as const;
  }

  /** A draft of the calling seller; the seller comes from the token. */
  create(actor: CatalogActor, dto: CreateProductDto) {
    if (actor.role !== CatalogRole.SELLER) throw new AppError('FORBIDDEN');
    return this.sellerProducts.create(this.policy.assertCanCreate(actor), dto);
  }

  async update(
    actor: CatalogActor,
    id: string,
    dto: UpdateProductDto,
  ): Promise<UpdatedProduct> {
    const owner = await this.policy.assertCanModify(actor, id);
    const updated = await this.sellerProducts.update(owner, id, dto);
    if (actor.role === CatalogRole.SELLER)
      return { role: actor.role, data: updated };

    await this.audit.record(
      { userId: actor.adminId },
      {
        action: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: id,
        changes: { ...dto, sellerId: owner.sellerId },
      },
    );
    return { role: actor.role, data: await this.adminProducts.detail(id) };
  }

  /** Soft delete (orders keep pointing at the product); its listings are archived. */
  async remove(actor: CatalogActor, id: string) {
    const owner = await this.policy.assertCanModify(actor, id);
    const row = await this.sellerProducts.remove(owner, id);
    if (actor.role === CatalogRole.ADMIN)
      await this.audit.record(
        { userId: actor.adminId },
        {
          action: 'PRODUCT_DELETED',
          entityType: 'product',
          entityId: id,
          changes: { sellerId: owner.sellerId },
        },
      );
    return row;
  }
}
