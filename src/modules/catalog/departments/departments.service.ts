import { Injectable } from '@nestjs/common';
import { CategoryLevel, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import type { AdminContext } from '@/modules/admin/admin-access';
import { AdminTaxonomyService } from '@/modules/admin/taxonomy/admin-taxonomy.service';
import {
  assertNode,
  DEPARTMENT_LEVELS,
  NODE_ORDER,
  NODE_SELECT,
  NODE_WITH_CHILD_COUNT_SELECT,
} from '../taxonomy/category-nodes';
import {
  CreateDepartmentDto,
  DepartmentListQueryDto,
  UpdateDepartmentDto,
} from './dto/department.dto';

type DepartmentRow = Prisma.CategoryGetPayload<{
  select: typeof NODE_WITH_CHILD_COUNT_SELECT;
}>;

/**
 * Departments = top-level (MASTER) categories: Apparel, Footwear, Accessories… No table of their
 * own. Writes go through the admin taxonomy service (slugs, in-use check, audit log).
 */
@Injectable()
export class DepartmentCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taxonomy: AdminTaxonomyService,
  ) {}

  list(query: DepartmentListQueryDto) {
    const where: Prisma.CategoryWhereInput = {
      level: CategoryLevel.MASTER,
      isActive: true,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    return paginate<DepartmentRow>(
      this.prisma.category,
      { where, select: NODE_WITH_CHILD_COUNT_SELECT, orderBy: NODE_ORDER },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** With its active sub-categories. */
  async detail(id: string) {
    const department = await this.prisma.category.findFirst({
      where: { id, level: CategoryLevel.MASTER, isActive: true },
      select: {
        ...NODE_SELECT,
        children: {
          where: { isActive: true },
          select: NODE_WITH_CHILD_COUNT_SELECT,
          orderBy: NODE_ORDER,
        },
      },
    });
    if (!department) throw new AppError('DEPARTMENT_NOT_FOUND');
    return { ...department, ancestors: [] };
  }

  create(admin: AdminContext, dto: CreateDepartmentDto) {
    return this.taxonomy.createCategory(admin, dto);
  }

  async update(admin: AdminContext, id: string, dto: UpdateDepartmentDto) {
    await assertNode(
      this.prisma,
      id,
      DEPARTMENT_LEVELS,
      'DEPARTMENT_NOT_FOUND',
    );
    return this.taxonomy.updateCategory(admin, id, dto);
  }

  /** Only an empty, unused department (409 CATEGORY_IN_USE otherwise). */
  async remove(admin: AdminContext, id: string) {
    await assertNode(
      this.prisma,
      id,
      DEPARTMENT_LEVELS,
      'DEPARTMENT_NOT_FOUND',
    );
    return this.taxonomy.deleteCategory(admin, id);
  }
}
