import { Injectable } from '@nestjs/common';
import { Prisma, SizeChart } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { CatalogAccessService } from '../catalog-access/catalog-access.service';
import { SellerActor } from '../seller-access';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import { SizeChartRow, checkMeasurements } from './catalog-rules';
import {
  CreateSizeChartDto,
  SizeChartQueryDto,
  UpdateSizeChartDto,
} from './dto/size-chart.dto';

const chartInclude = {
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
} satisfies Prisma.SizeChartInclude;

/**
 * Brand × article-type size charts. A seller sees platform charts (no owner) and its own,
 * and edits only its own.
 */
@Injectable()
export class SizeChartsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CatalogAccessService,
    private readonly taxonomy: TaxonomyService,
  ) {}

  list(sellerId: string, query: SizeChartQueryDto) {
    const and: Prisma.SizeChartWhereInput[] = [
      { OR: [{ createdBySellerId: sellerId }, { createdBySellerId: null }] },
    ];
    if (query.categoryId) and.push({ categoryId: query.categoryId });
    if (query.brandId)
      and.push({ OR: [{ brandId: query.brandId }, { brandId: null }] });
    return this.prisma.sizeChart.findMany({
      where: { AND: and },
      include: chartInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });
  }

  async create(actor: SellerActor, dto: CreateSizeChartDto) {
    const { sellerId } = actor;
    await this.access.assertCategorySellable(sellerId, dto.categoryId);
    if (dto.brandId)
      await this.access.assertBrandSellable(sellerId, dto.brandId);
    const rows = await this.checkRows(dto.categoryId, dto.measurements);

    return this.prisma.sizeChart.create({
      data: {
        categoryId: dto.categoryId,
        brandId: dto.brandId ?? null,
        createdBySellerId: sellerId,
        name: dto.name,
        unit: dto.unit,
        measurements: rows as unknown as Prisma.InputJsonValue,
      },
      include: chartInclude,
    });
  }

  async update(actor: SellerActor, id: string, dto: UpdateSizeChartDto) {
    const { sellerId } = actor;
    const chart = await this.prisma.sizeChart.findFirst({
      where: { id, createdBySellerId: sellerId },
    });
    if (!chart) throw new AppError('SIZE_CHART_NOT_FOUND');

    const categoryId = dto.categoryId ?? chart.categoryId;
    const brandId = dto.brandId === undefined ? chart.brandId : dto.brandId;
    const scopeChanged =
      categoryId !== chart.categoryId || brandId !== chart.brandId;
    if (scopeChanged) {
      // Products already pointing at this chart must keep a chart of their own type / brand.
      const mismatched = await this.prisma.catalogProduct.count({
        where: {
          sizeChartId: chart.id,
          deletedAt: null,
          OR: [
            { categoryId: { not: categoryId } },
            ...(brandId ? [{ brandId: { not: brandId } }] : []),
          ],
        },
      });
      if (mismatched) throw new AppError('SIZE_CHART_MISMATCH');
      if (categoryId !== chart.categoryId)
        await this.access.assertCategorySellable(sellerId, categoryId);
      if (brandId && brandId !== chart.brandId)
        await this.access.assertBrandSellable(sellerId, brandId);
    }

    const measurements =
      dto.measurements !== undefined || categoryId !== chart.categoryId
        ? await this.checkRows(
            categoryId,
            dto.measurements ?? (chart.measurements as unknown[]),
          )
        : undefined;

    return this.prisma.sizeChart.update({
      where: { id: chart.id },
      data: {
        categoryId,
        brandId,
        name: dto.name ?? undefined,
        unit: dto.unit ?? undefined,
        measurements: measurements as unknown as
          Prisma.InputJsonValue | undefined,
      },
      include: chartInclude,
    });
  }

  /** A chart a product of this seller / type / brand may use: platform or own, same type, same or no brand. */
  async assertUsable(
    sellerId: string,
    chartId: string,
    categoryId: string,
    brandId: string,
  ): Promise<SizeChart> {
    const chart = await this.prisma.sizeChart.findFirst({
      where: {
        id: chartId,
        OR: [{ createdBySellerId: sellerId }, { createdBySellerId: null }],
      },
    });
    if (!chart)
      throw new AppError('SIZE_CHART_NOT_FOUND', { field: 'sizeChartId' });
    if (
      chart.categoryId !== categoryId ||
      (chart.brandId && chart.brandId !== brandId)
    )
      throw new AppError('SIZE_CHART_MISMATCH', { field: 'sizeChartId' });
    return chart;
  }

  /** Rows must use the article type's sizes (any gender) when the type has sizes set up. */
  private async checkRows(
    categoryId: string,
    measurements: unknown[],
  ): Promise<SizeChartRow[]> {
    const sizes = await this.taxonomy.getCategorySizeOptions(categoryId);
    const result = checkMeasurements(
      measurements,
      sizes.map((s) => s.name),
    );
    if (!result.ok)
      throw new AppError('SIZE_CHART_INVALID', {
        params: { reason: result.reason },
        field: 'measurements',
      });
    return result.rows;
  }
}
