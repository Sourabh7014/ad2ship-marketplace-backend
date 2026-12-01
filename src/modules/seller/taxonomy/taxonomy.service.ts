import { Injectable } from '@nestjs/common';
import { CategoryLevel, Gender, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { CategoryQueryDto } from './taxonomy.dto';

/** Numeric levels kept for the seller panel: 1 master → 2 sub → 3 article type. */
const LEVEL_NUMBER: Record<CategoryLevel, number> = {
  MASTER: 1,
  SUB: 2,
  ARTICLE_TYPE: 3,
};
const LEVEL_FROM_INPUT: Record<string, CategoryLevel> = {
  '1': CategoryLevel.MASTER,
  '2': CategoryLevel.SUB,
  '3': CategoryLevel.ARTICLE_TYPE,
  MASTER: CategoryLevel.MASTER,
  SUB: CategoryLevel.SUB,
  ARTICLE_TYPE: CategoryLevel.ARTICLE_TYPE,
};

const sizeGroupWithSizes = {
  include: {
    sizes: {
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    },
  },
} satisfies { include: Prisma.SizeGroupInclude };

const categorySizeInclude = {
  sizeGroup: sizeGroupWithSizes,
} satisfies Prisma.CategorySizeGroupInclude;

type CategoryRow = Prisma.CategoryGetPayload<object>;
type MappingRow = Prisma.CategorySizeGroupGetPayload<{
  include: typeof categorySizeInclude;
}>;
type SizeGroupRow = Prisma.SizeGroupGetPayload<typeof sizeGroupWithSizes>;

export interface CategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  path: string;
  level: number;
  levelKey: CategoryLevel;
  imageKey: string | null;
  categorySizes?: ReturnType<TaxonomyService['mapMapping']>[];
  children?: CategoryNode[];
}

/**
 * Read-only taxonomy for seller forms (and later the shop):
 * master → sub → article type, plus the standard size groups each article type offers.
 * Gender is a product attribute, not a level — size groups can be gender-specific instead.
 */
@Injectable()
export class TaxonomyService {
  constructor(private readonly prisma: PrismaService) {}

  /** The whole active tree in one call; article types carry their size groups. */
  async getHierarchy(): Promise<CategoryNode[]> {
    const [categories, mappings] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.categorySizeGroup.findMany({
        where: { sizeGroup: { isActive: true } },
        include: categorySizeInclude,
        orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
      }),
    ]);

    const sizesByCategory = new Map<string, MappingRow[]>();
    for (const m of mappings) {
      const key = m.categoryId.toString();
      sizesByCategory.set(key, [...(sizesByCategory.get(key) ?? []), m]);
    }

    const nodes = new Map<string, CategoryNode>();
    for (const c of categories) nodes.set(c.id.toString(), this.mapCategory(c));
    const roots: CategoryNode[] = [];
    for (const c of categories) {
      const node = nodes.get(c.id.toString())!;
      const own = sizesByCategory.get(node.id);
      if (c.level === CategoryLevel.ARTICLE_TYPE || own)
        node.categorySizes = (own ?? []).map((m) => this.mapMapping(m));
      const parent = c.parentId ? nodes.get(c.parentId.toString()) : null;
      if (parent) (parent.children ??= []).push(node);
      else if (!c.parentId) roots.push(node);
      // A child whose parent is inactive is hidden with it.
    }
    return roots;
  }

  async getCategories(query: CategoryQueryDto): Promise<CategoryNode[]> {
    const where: Prisma.CategoryWhereInput = { isActive: true };
    if (query.parentId !== undefined && query.parentId !== '') {
      where.parentId = ['root', 'null'].includes(query.parentId.toLowerCase())
        ? null
        : parseId(query.parentId, 'parentId');
    }
    if (query.level) where.level = LEVEL_FROM_INPUT[query.level];

    const rows = await this.prisma.category.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        children: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        sizeGroups: {
          where: { sizeGroup: { isActive: true } },
          include: categorySizeInclude,
          orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
        },
      },
    });
    return rows.map((c) => ({
      ...this.mapCategory(c),
      children: c.children.map((child) => this.mapCategory(child)),
      categorySizes: c.sizeGroups.map((m) => this.mapMapping(m)),
    }));
  }

  async getSizeGroups() {
    const groups = await this.prisma.sizeGroup.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      ...sizeGroupWithSizes,
    });
    return groups.map((g) => this.mapSizeGroup(g));
  }

  /**
   * Size groups for a category. If the category has none of its own, the nearest ancestor's
   * are used (so a new article type inherits from its sub-category).
   */
  async getCategorySizes(categoryId: bigint, gender?: Gender) {
    let current = await this.prisma.category.findFirst({
      where: { id: categoryId, isActive: true },
      select: { id: true, parentId: true },
    });
    if (!current) throw new AppError('CATEGORY_NOT_FOUND');

    const genderFilter: Prisma.CategorySizeGroupWhereInput = gender
      ? { OR: [{ gender: null }, { gender }] }
      : {};
    for (let depth = 0; current && depth < 5; depth++) {
      const mappings = await this.prisma.categorySizeGroup.findMany({
        where: {
          categoryId: current.id,
          sizeGroup: { isActive: true },
          ...genderFilter,
        },
        include: categorySizeInclude,
        orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
      });
      if (mappings.length) return mappings.map((m) => this.mapMapping(m));
      current = current.parentId
        ? await this.prisma.category.findUnique({
            where: { id: current.parentId },
            select: { id: true, parentId: true },
          })
        : null;
    }
    return [];
  }

  // -------------------------------------------------------------------------

  private mapCategory(c: CategoryRow): CategoryNode {
    return {
      id: c.id.toString(),
      parentId: c.parentId?.toString() ?? null,
      name: c.name,
      slug: c.slug,
      path: c.path,
      level: LEVEL_NUMBER[c.level],
      levelKey: c.level,
      imageKey: c.imageKey,
    };
  }

  mapMapping(m: MappingRow) {
    return {
      id: m.id.toString(),
      isDefault: m.isDefault,
      gender: m.gender,
      /** The chart to show: this article type's own template, else the size group's. */
      sizeChartConfig: m.sizeChartConfig ?? m.sizeGroup.sizeChartConfig,
      sizeGroup: this.mapSizeGroup(m.sizeGroup),
    };
  }

  private mapSizeGroup(g: SizeGroupRow) {
    return {
      id: g.id.toString(),
      code: g.code,
      name: g.name,
      description: g.description,
      sizeChartConfig: g.sizeChartConfig,
      sizes: g.sizes.map((s) => ({
        id: s.id.toString(),
        sizeGroupId: g.id.toString(),
        code: s.code,
        name: s.name,
        sortOrder: s.sortOrder,
      })),
    };
  }
}
