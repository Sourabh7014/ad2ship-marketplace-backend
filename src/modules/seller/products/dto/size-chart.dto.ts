import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MeasurementUnit } from '@prisma/client';
import { IsArray, IsOptional } from 'class-validator';
import { EnumField, IdField, TextField } from '@/common/validation/fields';

export class SizeChartQueryDto {
  @IdField('Product type', { optional: true })
  categoryId?: string;

  /** Charts of this brand, plus charts not tied to a brand. */
  @IdField('Brand', { optional: true })
  brandId?: string;
}

export class CreateSizeChartDto {
  /** An article type from GET /seller/categories/allowed. */
  @IdField('Product type')
  categoryId!: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @TextField('Size chart name', 120)
  name!: string;

  @EnumField(MeasurementUnit, 'Unit')
  unit!: MeasurementUnit;

  /** [{ "size": "M", "chest": 40, "length": 28 }] — one row per size. Rows are checked in the service. */
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    example: [{ size: 'M', chest: 40, length: 28 }],
  })
  @IsArray({ message: 'Measurements must be a list of rows, one per size.' })
  measurements!: unknown[];
}

export class UpdateSizeChartDto {
  @IdField('Product type', { optional: true })
  categoryId?: string;

  /** `null` = a chart for every brand. */
  @IdField('Brand', { optional: true, nullable: true })
  brandId?: string | null;

  @TextField('Size chart name', 120, { optional: true })
  name?: string;

  @EnumField(MeasurementUnit, 'Unit', { optional: true })
  unit?: MeasurementUnit;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    example: [{ size: 'M', chest: 40, length: 28 }],
  })
  @IsOptional()
  @IsArray({ message: 'Measurements must be a list of rows, one per size.' })
  measurements?: unknown[];
}
