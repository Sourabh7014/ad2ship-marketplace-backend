import { IdListField, IntField, TextField } from '@/common/validation/fields';

export class AddProductMediaDto {
  /** Key returned by POST /seller/products/media/upload. */
  @TextField('Image', 255)
  fileKey!: string;

  @TextField('Image description', 200, { optional: true })
  altText?: string;

  /** Position: 0 = main image. Left empty → added at the end. */
  @IntField('Position', { optional: true, min: 0, max: 50 })
  sortOrder?: number;
}

/** Every image id of the product, in the new order (first = main image). */
export class ReorderProductMediaDto {
  @IdListField('Images', 'Image', 50)
  mediaIds!: string[];
}
