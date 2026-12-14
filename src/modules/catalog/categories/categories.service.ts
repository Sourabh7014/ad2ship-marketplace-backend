import { Injectable } from '@nestjs/common';
import { CategoryLevel, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import type { AdminContext } from '@/modules/admin/admin-access';
import { AdminTaxonomyService } from '@/modules/admin/taxonomy/admin-taxonomy.service';
import {
  activeAncestors,
  assertNode,
  CATEGORY_LEVELS,
  NODE_ORDER,
  NODE_SELECT,
  NODE_WITH_CHILD_COUNT_SELECT,
  visibleBranches,
} from '../taxonomy/category-nodes';
import {
  CategoryListQueryDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto';

type CategoryRow = Prisma.CategoryGetPayload<{
  select: typeof NODE_WITH_CHILD_COUNT_SELECT;
}>;

/**
 * Sub-categories and product types. Reads: active ones whose parents are active too. Writes
 * (admin): the admin taxonomy service, so slugs, paths, the in-use check and the audit log
 * work as on /admin/taxonomy.
 */
@Injectable()
export class CategoryCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taxonomy: AdminTaxonomyService,
  ) {}

  async list(query: CategoryListQueryDto) {
    const [department, visible] = await Promise.all([
      query.departmentId
        ? this.prisma.category.findFirst({
            where: {
              id: query.departmentId,
              level: CategoryLevel.MASTER,
              isActive: true,
            },
            select: { path: true },
          })
        : null,
      visibleBranches(this.prisma),
    ]);
    if (query.departmentId && !department)
      throw new AppError('DEPARTMENT_NOT_FOUND', { field: 'departmentId' });

    const where: Prisma.CategoryWhereInput = {
      isActive: true,
      level: query.level ?? { in: CATEGORY_LEVELS },
      parentId: query.parentId,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
      AND: department
        ? [...visible, { path: { startsWith: `${department.path}/` } }]
        : visible,
    };
    return paginate<CategoryRow>(
      this.prisma.category,
      { where, select: NODE_WITH_CHILD_COUNT_SELECT, orderBy: NODE_ORDER },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** With its parents (department first) and active children. */
  async detail(id: string) {
    const category = await this.prisma.category.findFirst({
      where: { id, isActive: true, level: { in: CATEGORY_LEVELS } },
      select: {
        ...NODE_SELECT,
        children: {
          where: { isActive: true },
          select: NODE_WITH_CHILD_COUNT_SELECT,
          orderBy: NODE_ORDER,
        },
      },
    });
    const ancestors =
      category && (await activeAncestors(this.prisma, category.path));
    if (!category || !ancestors) throw new AppError('CATEGORY_NOT_FOUND');
    return { ...category, ancestors };
  }

  /** The level follows from the parent: department → SUB, sub-category → ARTICLE_TYPE. */
  create(admin: AdminContext, dto: CreateCategoryDto) {
    return this.taxonomy.createCategory(admin, dto);
  }

  async update(admin: AdminContext, id: string, dto: UpdateCategoryDto) {
    await assertNode(this.prisma, id, CATEGORY_LEVELS, 'CATEGORY_NOT_FOUND');
    return this.taxonomy.updateCategory(admin, id, dto);
  }

  /** Only an unused category (409 CATEGORY_IN_USE otherwise: turn it off with isActive false). */
  async remove(admin: AdminContext, id: string) {
    await assertNode(this.prisma, id, CATEGORY_LEVELS, 'CATEGORY_NOT_FOUND');
    return this.taxonomy.deleteCategory(admin, id);
  }
}
