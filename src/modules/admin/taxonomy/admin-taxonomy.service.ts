import { Injectable } from '@nestjs/common';
import {
  AttributeInputType,
  Category,
  CategoryLevel,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import {
  ATTRIBUTE_INPUT_TYPE_LABEL,
  listToText,
} from '@/common/messages/labels';
import {
  HSN_REGEX,
  cleanName,
  sizeKey,
  sizeToken,
  slugify,
} from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  AddCategorySizeGroupDto,
  AddSizeDto,
  CreateAttributeDto,
  CreateCategoryDto,
  CreateSizeGroupDto,
  SizeOptionDto,
  UpdateAttributeDto,
  UpdateCategoryDto,
  UpdateCategorySizeGroupDto,
  UpdateSizeDto,
  UpdateSizeGroupDto,
} from './dto';

type Db = Prisma.TransactionClient | PrismaService;

/** The level a child of each level gets; product types have no children. */
const LEVEL_BELOW: Partial<Record<CategoryLevel, CategoryLevel>> = {
  [CategoryLevel.MASTER]: CategoryLevel.SUB,
  [CategoryLevel.SUB]: CategoryLevel.ARTICLE_TYPE,
};

const CHOICE_TYPES: AttributeInputType[] = [
  AttributeInputType.SELECT,
  AttributeInputType.MULTI_SELECT,
];

const ATTRIBUTE_CODE_REGEX = /^[a-z][a-z0-9_]{0,59}$/;
const SIZE_GROUP_CODE_REGEX = /^[A-Z][A-Z0-9_]{0,59}$/;
const PATH_MAX = 400;

export const categoryCounts = {
  _count: {
    select: {
      children: true,
      products: { where: { deletedAt: null } },
      sellerCategories: true,
    },
  },
} satisfies Prisma.CategoryInclude;

type CountedCategory = Prisma.CategoryGetPayload<{
  include: typeof categoryCounts;
}>;

export type CategoryTreeNode = CountedCategory & {
  children: CategoryTreeNode[];
};

const sizeGroupInclude = {
  sizes: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
  _count: { select: { categories: true } },
} satisfies Prisma.SizeGroupInclude;

const mappingInclude = {
  sizeGroup: {
    include: { sizes: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] } },
  },
} satisfies Prisma.CategorySizeGroupInclude;

/** "Json?" columns are cleared with DbNull, not null. */
const jsonOrNull = (value: Record<string, unknown> | null | undefined) =>
  value === undefined
    ? undefined
    : value === null
      ? Prisma.DbNull
      : (value as Prisma.InputJsonValue);

/** Only the keys that were sent — what an audit row records as "changes". */
const sentFields = (dto: object) =>
  Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));

/**
 * Admin side of the taxonomy (permission catalog.taxonomy.manage): the category tree
 * (main category → sub-category → product type), the product form of each category
 * (category_attributes), the standard size lists (size_groups / sizes) and which size lists each
 * category offers (category_size_groups). Sellers read the same tables through TaxonomyService.
 * Every change writes an admin_audit_logs row.
 */
@Injectable()
export class AdminTaxonomyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // -------------------------------------------------------------- categories

  /** The whole tree, inactive categories included, with product / seller counts. */
  async tree(): Promise<CategoryTreeNode[]> {
    const rows = await this.prisma.category.findMany({
      include: categoryCounts,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const nodes = new Map<string, CategoryTreeNode>(
      rows.map((r) => [r.id, { ...r, children: [] }]),
    );
    const roots: CategoryTreeNode[] = [];
    for (const row of rows) {
      const node = nodes.get(row.id)!;
      const parent = row.parentId ? nodes.get(row.parentId) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  /**
   * One category with its parents (root first), children, own product details, the details it
   * inherits from its parents, and its size groups.
   */
  async detail(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        ...categoryCounts,
        children: {
          include: categoryCounts,
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        attributes: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
        sizeGroups: {
          include: mappingInclude,
          orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
        },
      },
    });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND');

    const ancestors = await this.ancestors(category.parentId);
    const ownCodes = new Set(category.attributes.map((a) => a.code));
    const inherited = ancestors.length
      ? await this.prisma.categoryAttribute.findMany({
          where: { categoryId: { in: ancestors.map((a) => a.id) } },
          orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
        })
      : [];
    // A deeper definition of the same code wins, as in TaxonomyService.getCategoryAttributes.
    const depth = new Map(ancestors.map((a, i) => [a.id, i]));
    inherited.sort(
      (a, b) => depth.get(a.categoryId)! - depth.get(b.categoryId)!,
    );
    const byCode = new Map<string, (typeof inherited)[number]>();
    for (const row of inherited)
      if (!ownCodes.has(row.code)) byCode.set(row.code, row);

    return {
      ...category,
      ancestors,
      inheritedAttributes: [...byCode.values()],
    };
  }

  async createCategory(admin: AdminContext, dto: CreateCategoryDto) {
    const row = await this.prisma.$transaction((tx) =>
      this.createCategoryTx(tx, admin, dto),
    );
    return this.detail(row.id);
  }

  /**
   * Adds a category inside the caller's transaction (also used when a seller's category request
   * is approved). The level follows from the parent.
   */
  async createCategoryTx(
    tx: Prisma.TransactionClient,
    admin: AdminContext,
    dto: CreateCategoryDto,
    auditReason?: string,
  ): Promise<Category> {
    const name = cleanName(dto.name);
    const parent = dto.parentId
      ? await tx.category.findUnique({ where: { id: dto.parentId } })
      : null;
    if (dto.parentId && !parent)
      throw new AppError('CATEGORY_NOT_FOUND', { field: 'parentId' });
    const level = parent ? LEVEL_BELOW[parent.level] : CategoryLevel.MASTER;
    if (!level)
      throw new AppError('CATEGORY_LEVEL_INVALID', { field: 'parentId' });

    await this.assertNameFree(tx, name, parent?.id ?? null);
    const slug = await this.freeSlug(tx, dto.slug, name, parent);
    const path = parent ? `${parent.path}/${slug}` : slug;
    if (path.length > PATH_MAX)
      throw new AppError('CATEGORY_PATH_TOO_LONG', { field: 'slug' });

    const sortOrder =
      dto.sortOrder ??
      ((
        await tx.category.aggregate({
          where: { parentId: parent?.id ?? null },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? -1) + 1;

    const row = await tx.category.create({
      data: {
        name,
        slug,
        path,
        level,
        parentId: parent?.id ?? null,
        sortOrder,
        defaultHsnCode: this.hsnOrNull(dto.defaultHsnCode) ?? null,
        isReturnable: dto.isReturnable ?? parent?.isReturnable ?? true,
        isExchangeable: dto.isExchangeable ?? parent?.isExchangeable ?? true,
        returnWindowDays:
          dto.returnWindowDays ?? parent?.returnWindowDays ?? 14,
      },
    });
    await this.audit.record(
      admin,
      {
        action: 'CATEGORY_CREATED',
        entityType: 'category',
        entityId: row.id,
        reason: auditReason,
        changes: { name, slug, path, level, parentId: row.parentId },
      },
      tx,
    );
    return row;
  }

  async updateCategory(
    admin: AdminContext,
    id: string,
    dto: UpdateCategoryDto,
  ) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND');

    const data: Prisma.CategoryUpdateInput = {};
    if (dto.name !== undefined) {
      const name = cleanName(dto.name);
      if (name.toLowerCase() !== category.name.toLowerCase())
        await this.assertNameFree(this.prisma, name, category.parentId, id);
      data.name = name;
    }

    let newPath: string | null = null;
    if (dto.slug !== undefined) {
      const slug = this.slugFrom(dto.slug);
      if (slug !== category.slug) {
        await this.assertSlugFree(this.prisma, slug, id);
        const parentPath = category.path.slice(
          0,
          category.path.length - category.slug.length,
        ); // "apparel/" or ""
        newPath = `${parentPath}${slug}`;
        const longest = await this.prisma.category.findFirst({
          where: { path: { startsWith: `${category.path}/` } },
          orderBy: { path: 'desc' },
          select: { path: true },
        });
        const growth = newPath.length - category.path.length;
        if (
          newPath.length > PATH_MAX ||
          (longest && longest.path.length + growth > PATH_MAX)
        )
          throw new AppError('CATEGORY_PATH_TOO_LONG', { field: 'slug' });
        data.slug = slug;
        data.path = newPath;
      }
    }
    if (dto.defaultHsnCode !== undefined)
      data.defaultHsnCode = this.hsnOrNull(dto.defaultHsnCode);
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
    if (dto.isReturnable !== undefined) data.isReturnable = dto.isReturnable;
    if (dto.isExchangeable !== undefined)
      data.isExchangeable = dto.isExchangeable;
    if (dto.returnWindowDays !== undefined)
      data.returnWindowDays = dto.returnWindowDays;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    await this.prisma.$transaction(async (tx) => {
      await tx.category.update({ where: { id }, data });
      if (newPath) {
        // Everything below keeps its own web names; only the leading part of the path changes.
        await tx.$executeRaw`
          UPDATE categories
          SET path = ${newPath}::text || substr(path, ${category.path.length + 1}::int),
              updated_at = now()
          WHERE path LIKE ${`${category.path}/%`}::text`;
      }
      await this.audit.record(
        admin,
        {
          action: 'CATEGORY_UPDATED',
          entityType: 'category',
          entityId: id,
          changes: sentFields(dto),
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /**
   * Only an unused category can be deleted: no sub-categories, products (also deleted ones, which
   * still point at it), size charts, seller approvals, commission rules or coupons. Its product
   * details and size-group links go with it.
   */
  async deleteCategory(admin: AdminContext, id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            children: true,
            products: true,
            sizeCharts: true,
            sellerCategories: true,
            commissionRules: true,
            couponTargets: true,
          },
        },
      },
    });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND');
    const c = category._count;
    const uses = [
      [c.children, 'sub-categories'],
      [c.products, 'products'],
      [c.sizeCharts, 'size charts'],
      [c.sellerCategories, 'seller approvals'],
      [c.commissionRules, 'commission rules'],
      [c.couponTargets, 'coupons'],
    ]
      .filter(([n]) => Number(n) > 0)
      .map(([n, what]) => `${n} ${what}`);
    if (uses.length)
      throw new AppError('CATEGORY_IN_USE', {
        params: { category: category.name, items: listToText(uses) },
        details: c,
      });

    await this.prisma.$transaction(async (tx) => {
      await tx.category.delete({ where: { id } });
      await this.audit.record(
        admin,
        {
          action: 'CATEGORY_DELETED',
          entityType: 'category',
          entityId: id,
          changes: { name: category.name, path: category.path },
        },
        tx,
      );
    });
    return { id };
  }

  // ------------------------------------------------------ product details

  async createAttribute(
    admin: AdminContext,
    categoryId: string,
    dto: CreateAttributeDto,
  ) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
    });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND');
    const code = this.attributeCode(dto.code);
    const taken = await this.prisma.categoryAttribute.findUnique({
      where: { categoryId_code: { categoryId, code } },
    });
    if (taken)
      throw new AppError('ATTRIBUTE_CODE_TAKEN', {
        params: { code },
        field: 'code',
      });
    const allowedValues = this.cleanChoices(
      dto.allowedValues ?? [],
      dto.inputType,
    );
    const sortOrder =
      dto.sortOrder ??
      ((
        await this.prisma.categoryAttribute.aggregate({
          where: { categoryId },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? -1) + 1;

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.categoryAttribute.create({
        data: {
          categoryId,
          code,
          label: cleanName(dto.label),
          inputType: dto.inputType,
          allowedValues,
          isMandatory: dto.isMandatory ?? false,
          isFilterable: dto.isFilterable ?? false,
          sortOrder,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'ATTRIBUTE_CREATED',
          entityType: 'category_attribute',
          entityId: row.id,
          changes: {
            categoryId,
            ...sentFields({ ...dto, code, allowedValues }),
          },
        },
        tx,
      );
      return row;
    });
  }

  /** Code and input type stay fixed: products already store values under them. */
  async updateAttribute(
    admin: AdminContext,
    attributeId: string,
    dto: UpdateAttributeDto,
  ) {
    const attr = await this.prisma.categoryAttribute.findUnique({
      where: { id: attributeId },
    });
    if (!attr) throw new AppError('ATTRIBUTE_NOT_FOUND');

    const data: Prisma.CategoryAttributeUpdateInput = {};
    if (dto.label !== undefined) data.label = cleanName(dto.label);
    if (dto.allowedValues !== undefined) {
      const values = this.cleanChoices(dto.allowedValues, attr.inputType);
      const kept = new Set(values.map((v) => v.toLowerCase()));
      const removed = attr.allowedValues.filter(
        (v) => !kept.has(v.trim().toLowerCase()),
      );
      if (removed.length) {
        const used = await this.choicesInUse(attr, removed);
        if (used.length)
          throw new AppError('ATTRIBUTE_VALUE_IN_USE', {
            params: { attribute: attr.label, values: listToText(used) },
            field: 'allowedValues',
          });
      }
      data.allowedValues = values;
    }
    if (dto.isMandatory !== undefined) data.isMandatory = dto.isMandatory;
    if (dto.isFilterable !== undefined) data.isFilterable = dto.isFilterable;
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.categoryAttribute.update({
        where: { id: attributeId },
        data,
      });
      await this.audit.record(
        admin,
        {
          action: 'ATTRIBUTE_UPDATED',
          entityType: 'category_attribute',
          entityId: attributeId,
          changes: sentFields(dto),
        },
        tx,
      );
      return row;
    });
  }

  /** Not while a product still has a value for it (sellers could no longer save that product). */
  async deleteAttribute(admin: AdminContext, attributeId: string) {
    const attr = await this.prisma.categoryAttribute.findUnique({
      where: { id: attributeId },
    });
    if (!attr) throw new AppError('ATTRIBUTE_NOT_FOUND');
    const ids = await this.subtreeIds(attr.categoryId);
    const [{ count }] = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count
      FROM catalog_products
      WHERE deleted_at IS NULL
        AND category_id = ANY(${ids}::uuid[])
        AND jsonb_exists(attributes, ${attr.code}::text)`;
    if (count > 0)
      throw new AppError('ATTRIBUTE_IN_USE', {
        params: { count, attribute: attr.label },
      });

    await this.prisma.$transaction(async (tx) => {
      await tx.categoryAttribute.delete({ where: { id: attributeId } });
      await this.audit.record(
        admin,
        {
          action: 'ATTRIBUTE_DELETED',
          entityType: 'category_attribute',
          entityId: attributeId,
          changes: { categoryId: attr.categoryId, code: attr.code },
        },
        tx,
      );
    });
    return { id: attributeId };
  }

  // ------------------------------------------------------------ size groups

  listSizeGroups() {
    return this.prisma.sizeGroup.findMany({
      include: sizeGroupInclude,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async createSizeGroup(admin: AdminContext, dto: CreateSizeGroupDto) {
    const code = dto.code;
    if (!SIZE_GROUP_CODE_REGEX.test(code))
      throw new AppError('SIZE_GROUP_CODE_INVALID', { field: 'code' });
    if (await this.prisma.sizeGroup.findUnique({ where: { code } }))
      throw new AppError('SIZE_GROUP_CODE_TAKEN', {
        params: { code },
        field: 'code',
      });
    const sizes = this.cleanSizes(dto.sizes ?? []);
    const sortOrder =
      dto.sortOrder ??
      ((await this.prisma.sizeGroup.aggregate({ _max: { sortOrder: true } }))
        ._max.sortOrder ?? -1) + 1;

    const group = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sizeGroup.create({
        data: {
          code,
          name: cleanName(dto.name),
          description: dto.description?.trim() || null,
          sortOrder,
          sizeChartConfig: jsonOrNull(dto.sizeChartConfig),
          sizes: {
            create: sizes.map((s, i) => ({ ...s, sortOrder: i })),
          },
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'SIZE_GROUP_CREATED',
          entityType: 'size_group',
          entityId: row.id,
          changes: { code, name: row.name, sizes: sizes.map((s) => s.code) },
        },
        tx,
      );
      return row;
    });
    return this.getSizeGroup(group.id);
  }

  async updateSizeGroup(
    admin: AdminContext,
    id: string,
    dto: UpdateSizeGroupDto,
  ) {
    await this.getSizeGroup(id);
    const data: Prisma.SizeGroupUpdateInput = {};
    if (dto.name !== undefined) data.name = cleanName(dto.name);
    if (dto.description !== undefined)
      data.description = dto.description?.trim() || null;
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.sizeChartConfig !== undefined)
      data.sizeChartConfig = jsonOrNull(dto.sizeChartConfig);

    await this.prisma.$transaction(async (tx) => {
      await tx.sizeGroup.update({ where: { id }, data });
      await this.audit.record(
        admin,
        {
          action: 'SIZE_GROUP_UPDATED',
          entityType: 'size_group',
          entityId: id,
          changes: sentFields(dto),
        },
        tx,
      );
    });
    return this.getSizeGroup(id);
  }

  /** Only when no category offers it any more. Its sizes go with it. */
  async deleteSizeGroup(admin: AdminContext, id: string) {
    const group = await this.getSizeGroup(id);
    if (group._count.categories > 0)
      throw new AppError('SIZE_GROUP_IN_USE', {
        params: { count: group._count.categories },
      });
    await this.prisma.$transaction(async (tx) => {
      await tx.sizeGroup.delete({ where: { id } });
      await this.audit.record(
        admin,
        {
          action: 'SIZE_GROUP_DELETED',
          entityType: 'size_group',
          entityId: id,
          changes: { code: group.code },
        },
        tx,
      );
    });
    return { id };
  }

  async addSize(admin: AdminContext, sizeGroupId: string, dto: AddSizeDto) {
    const group = await this.getSizeGroup(sizeGroupId);
    const [size] = this.cleanSizes([dto]);
    if (group.sizes.some((s) => s.code === size.code))
      throw new AppError('SIZE_CODE_TAKEN', {
        params: { code: size.code },
        field: 'code',
      });
    if (group.sizes.some((s) => sizeKey(s.name) === sizeKey(size.name)))
      throw new AppError('SIZE_NAME_TAKEN', {
        params: { size: size.name },
        field: 'name',
      });
    const sortOrder =
      dto.sortOrder ?? Math.max(-1, ...group.sizes.map((s) => s.sortOrder)) + 1;

    await this.prisma.$transaction(async (tx) => {
      const row = await tx.size.create({
        data: { sizeGroupId, ...size, sortOrder },
      });
      await this.audit.record(
        admin,
        {
          action: 'SIZE_ADDED',
          entityType: 'size',
          entityId: row.id,
          changes: { sizeGroupId, ...size, sortOrder },
        },
        tx,
      );
    });
    return this.getSizeGroup(sizeGroupId);
  }

  async updateSize(admin: AdminContext, sizeId: string, dto: UpdateSizeDto) {
    const size = await this.prisma.size.findUnique({ where: { id: sizeId } });
    if (!size) throw new AppError('SIZE_NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.size.update({
        where: { id: sizeId },
        data: { sortOrder: dto.sortOrder, isActive: dto.isActive },
      });
      await this.audit.record(
        admin,
        {
          action: 'SIZE_UPDATED',
          entityType: 'size',
          entityId: sizeId,
          changes: sentFields(dto),
        },
        tx,
      );
    });
    return this.getSizeGroup(size.sizeGroupId);
  }

  // -------------------------------------------- category ↔ size groups

  async addCategorySizeGroup(
    admin: AdminContext,
    categoryId: string,
    dto: AddCategorySizeGroupDto,
  ) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
    });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND');
    const group = await this.prisma.sizeGroup.findUnique({
      where: { id: dto.sizeGroupId },
    });
    if (!group)
      throw new AppError('SIZE_GROUP_NOT_FOUND', { field: 'sizeGroupId' });
    const gender = dto.gender ?? null;
    // The unique index treats NULL genders as different, so check by hand.
    const existing = await this.prisma.categorySizeGroup.findFirst({
      where: { categoryId, sizeGroupId: group.id, gender },
    });
    if (existing)
      throw new AppError('CATEGORY_SIZE_GROUP_EXISTS', {
        field: 'sizeGroupId',
      });

    await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault)
        await tx.categorySizeGroup.updateMany({
          where: { categoryId, gender, isDefault: true },
          data: { isDefault: false },
        });
      const row = await tx.categorySizeGroup.create({
        data: {
          categoryId,
          sizeGroupId: group.id,
          gender,
          isDefault: dto.isDefault ?? false,
          sortOrder: dto.sortOrder ?? 0,
          sizeChartConfig: jsonOrNull(dto.sizeChartConfig),
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'CATEGORY_SIZE_GROUP_ADDED',
          entityType: 'category_size_group',
          entityId: row.id,
          changes: { categoryId, sizeGroupId: group.id, gender },
        },
        tx,
      );
    });
    return this.detail(categoryId);
  }

  async updateCategorySizeGroup(
    admin: AdminContext,
    mappingId: string,
    dto: UpdateCategorySizeGroupDto,
  ) {
    const mapping = await this.prisma.categorySizeGroup.findUnique({
      where: { id: mappingId },
    });
    if (!mapping) throw new AppError('CATEGORY_SIZE_GROUP_NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault)
        await tx.categorySizeGroup.updateMany({
          where: {
            categoryId: mapping.categoryId,
            gender: mapping.gender,
            isDefault: true,
            id: { not: mappingId },
          },
          data: { isDefault: false },
        });
      await tx.categorySizeGroup.update({
        where: { id: mappingId },
        data: {
          isDefault: dto.isDefault,
          sortOrder: dto.sortOrder,
          sizeChartConfig: jsonOrNull(dto.sizeChartConfig),
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'CATEGORY_SIZE_GROUP_UPDATED',
          entityType: 'category_size_group',
          entityId: mappingId,
          changes: sentFields(dto),
        },
        tx,
      );
    });
    return this.detail(mapping.categoryId);
  }

  /**
   * Sellers can no longer pick these sizes for new products of the category; sizes already on
   * products stay.
   */
  async removeCategorySizeGroup(admin: AdminContext, mappingId: string) {
    const mapping = await this.prisma.categorySizeGroup.findUnique({
      where: { id: mappingId },
    });
    if (!mapping) throw new AppError('CATEGORY_SIZE_GROUP_NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.categorySizeGroup.delete({ where: { id: mappingId } });
      await this.audit.record(
        admin,
        {
          action: 'CATEGORY_SIZE_GROUP_REMOVED',
          entityType: 'category_size_group',
          entityId: mappingId,
          changes: {
            categoryId: mapping.categoryId,
            sizeGroupId: mapping.sizeGroupId,
            gender: mapping.gender,
          },
        },
        tx,
      );
    });
    return this.detail(mapping.categoryId);
  }

  // ----------------------------------------------------------------- helpers

  /** Parents of a category, root first (the tree is at most three levels deep). */
  private async ancestors(parentId: string | null) {
    const chain: {
      id: string;
      name: string;
      level: CategoryLevel;
      slug: string;
    }[] = [];
    let next = parentId;
    for (let depth = 0; next && depth < 5; depth++) {
      const row = await this.prisma.category.findUnique({
        where: { id: next },
        select: {
          id: true,
          name: true,
          level: true,
          slug: true,
          parentId: true,
        },
      });
      if (!row) break;
      chain.unshift({
        id: row.id,
        name: row.name,
        level: row.level,
        slug: row.slug,
      });
      next = row.parentId;
    }
    return chain;
  }

  /** The category and every category below it (by path). */
  private async subtreeIds(categoryId: string): Promise<string[]> {
    const category = await this.prisma.category.findUniqueOrThrow({
      where: { id: categoryId },
      select: { path: true },
    });
    const rows = await this.prisma.category.findMany({
      where: {
        OR: [{ id: categoryId }, { path: { startsWith: `${category.path}/` } }],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** Which of these options products in the category (and below) still have. */
  private async choicesInUse(
    attr: { categoryId: string; code: string; inputType: AttributeInputType },
    removed: string[],
  ): Promise<string[]> {
    if (!CHOICE_TYPES.includes(attr.inputType)) return [];
    const ids = await this.subtreeIds(attr.categoryId);
    const lower = removed.map((v) => v.trim().toLowerCase());
    const rows =
      attr.inputType === AttributeInputType.SELECT
        ? await this.prisma.$queryRaw<{ value: string }[]>`
            SELECT DISTINCT attributes->>${attr.code}::text AS value
            FROM catalog_products
            WHERE deleted_at IS NULL
              AND category_id = ANY(${ids}::uuid[])
              AND lower(attributes->>${attr.code}::text) = ANY(${lower}::text[])`
        : await this.prisma.$queryRaw<{ value: string }[]>`
            SELECT DISTINCT choice AS value
            FROM catalog_products,
              jsonb_array_elements_text(
                CASE WHEN jsonb_typeof(attributes->${attr.code}::text) = 'array'
                  THEN attributes->${attr.code}::text ELSE '[]'::jsonb END
              ) AS choice
            WHERE deleted_at IS NULL
              AND category_id = ANY(${ids}::uuid[])
              AND lower(choice) = ANY(${lower}::text[])`;
    return rows.map((r) => r.value);
  }

  private async getSizeGroup(id: string) {
    const group = await this.prisma.sizeGroup.findUnique({
      where: { id },
      include: sizeGroupInclude,
    });
    if (!group) throw new AppError('SIZE_GROUP_NOT_FOUND');
    return group;
  }

  /** "Sleeve Length" / "sleeve-length" → "sleeve_length". */
  private attributeCode(raw: string): string {
    const code = raw
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    if (!ATTRIBUTE_CODE_REGEX.test(code))
      throw new AppError('ATTRIBUTE_CODE_INVALID', { field: 'code' });
    return code;
  }

  /** Options without repeats (case-insensitive, first spelling kept); only choice types have them. */
  private cleanChoices(values: string[], inputType: AttributeInputType) {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of values) {
      const value = cleanName(raw);
      if (!value || seen.has(value.toLowerCase())) continue;
      seen.add(value.toLowerCase());
      list.push(value);
    }
    const isChoice = CHOICE_TYPES.includes(inputType);
    if (isChoice && !list.length)
      throw new AppError('ATTRIBUTE_CHOICES_REQUIRED', {
        field: 'allowedValues',
      });
    if (!isChoice && list.length)
      throw new AppError('ATTRIBUTE_CHOICES_NOT_ALLOWED', {
        params: { type: ATTRIBUTE_INPUT_TYPE_LABEL[inputType] },
        field: 'allowedValues',
      });
    return list;
  }

  /** Codes as "UK-7", names with single spaces; no code or name twice. */
  private cleanSizes(sizes: SizeOptionDto[]) {
    const codes = new Set<string>();
    const names = new Set<string>();
    return sizes.map((s, i) => {
      const code = sizeToken(s.code);
      const name = cleanName(s.name);
      if (codes.has(code))
        throw new AppError('SIZE_CODE_TAKEN', {
          params: { code },
          field: `sizes.${i}.code`,
        });
      if (names.has(sizeKey(name)))
        throw new AppError('SIZE_NAME_TAKEN', {
          params: { size: name },
          field: `sizes.${i}.name`,
        });
      codes.add(code);
      names.add(sizeKey(name));
      return { code, name };
    });
  }

  private hsnOrNull(value: string | null | undefined): string | null {
    const hsn = value?.trim();
    if (!hsn) return null;
    if (!HSN_REGEX.test(hsn))
      throw new AppError('HSN_INVALID', { field: 'defaultHsnCode' });
    return hsn;
  }

  private slugFrom(text: string): string {
    const slug = slugify(text, 140);
    if (!slug) throw new AppError('SLUG_INVALID', { field: 'slug' });
    return slug;
  }

  /**
   * The given web name must be free. One made from the name may get the parent's web name in
   * front when it is taken ("bags" → "accessories-bags").
   */
  private async freeSlug(
    db: Db,
    given: string | undefined,
    name: string,
    parent: Category | null,
  ): Promise<string> {
    if (given) {
      const slug = this.slugFrom(given);
      await this.assertSlugFree(db, slug);
      return slug;
    }
    const slug = this.slugFrom(name);
    const candidates = parent
      ? [slug, slugify(`${parent.slug}-${slug}`, 140)]
      : [slug];
    for (const candidate of candidates)
      if (!(await db.category.findUnique({ where: { slug: candidate } })))
        return candidate;
    throw new AppError('CATEGORY_SLUG_TAKEN', {
      params: { slug },
      field: 'slug',
    });
  }

  private async assertSlugFree(db: Db, slug: string, exceptId?: string) {
    const taken = await db.category.findUnique({ where: { slug } });
    if (taken && taken.id !== exceptId)
      throw new AppError('CATEGORY_SLUG_TAKEN', {
        params: { slug },
        field: 'slug',
      });
  }

  /** No two siblings with the same name (case-insensitive). */
  private async assertNameFree(
    db: Db,
    name: string,
    parentId: string | null,
    exceptId?: string,
  ) {
    const taken = await db.category.findFirst({
      where: {
        parentId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (taken)
      throw new AppError('CATEGORY_NAME_TAKEN', {
        params: { category: taken.name },
        field: 'name',
      });
  }
}
