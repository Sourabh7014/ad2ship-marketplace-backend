import { BusinessType, GstRegistrationType } from '@prisma/client';
import { EnumField, IdListField, TextField } from '@/common/validation/fields';

export class KycCategoriesDto {
  /** The full selection of MASTER / SUB category ids (pending requests not in the list are dropped). */
  @IdListField('Categories', 'Category', 25)
  categoryIds!: string[];
}

export class KycAgreementDto {
  @TextField('Agreement version', 20)
  agreementVersion!: string;
}

export class KycRequirementsQueryDto {
  @EnumField(BusinessType, 'Business type', { optional: true })
  businessType?: BusinessType;

  @EnumField(GstRegistrationType, 'GST type', { optional: true })
  gstType?: GstRegistrationType;
}
