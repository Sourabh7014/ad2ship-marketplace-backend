import { GstRegistrationType } from '@prisma/client';
import {
  CodeField,
  EnumField,
  StateCodeField,
  TextField,
} from '@/common/validation/fields';

/**
 * REGULAR / COMPOSITION → send `gstin` (state is taken from its first two digits).
 * UNREGISTERED_ENROLLED (seller without GST) → send `enrolmentId` + `stateCode`; such sellers
 * can only sell inside that one state.
 */
export class KycGstRegistrationDto {
  @EnumField(GstRegistrationType, 'GST registration type', { optional: true })
  type?: GstRegistrationType;

  @CodeField('GSTIN', 20, { optional: true })
  gstin?: string;

  @CodeField('GST enrolment ID', 20, { optional: true })
  enrolmentId?: string;

  @StateCodeField({ optional: true })
  stateCode?: string;

  @TextField('Legal name as per GST', 200, { optional: true })
  legalNameAsPerGst?: string;

  @TextField('Trade name', 200, { optional: true })
  tradeName?: string;
}
