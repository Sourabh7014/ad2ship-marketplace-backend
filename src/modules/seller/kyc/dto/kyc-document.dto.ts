import { DocumentType } from '@prisma/client';
import {
  ChoiceField,
  DateField,
  IdField,
  TextField,
} from '@/common/validation/fields';

/** Names the old seller form used → real DocumentType. */
export const DOCUMENT_TYPE_ALIASES: Record<string, DocumentType> = {
  PAN: DocumentType.PAN_CARD,
  GST: DocumentType.GST_CERTIFICATE,
  GSTIN: DocumentType.GST_CERTIFICATE,
  CIN: DocumentType.CERTIFICATE_OF_INCORPORATION,
  TRADEMARK: DocumentType.TRADEMARK_CERTIFICATE,
  CHEQUE: DocumentType.CANCELLED_CHEQUE,
  AADHAAR: DocumentType.OWNER_ID_PROOF,
  AADHAR: DocumentType.OWNER_ID_PROOF,
};

const DOCUMENT_TYPE_INPUTS = [
  ...Object.values(DocumentType),
  ...Object.keys(DOCUMENT_TYPE_ALIASES),
];

export class KycDocumentDto {
  /** A DocumentType (PAN_CARD, GST_CERTIFICATE, …), any case. Old names PAN, GSTIN, CIN, TRADEMARK, CHEQUE, AADHAAR also work. */
  @ChoiceField(DOCUMENT_TYPE_INPUTS, 'Document type')
  documentType!: string;

  @TextField('Document number', 40, { optional: true })
  documentNumber?: string;

  /** Key returned by POST /seller-api/kyc/documents/upload. */
  @TextField('File', 255)
  fileKey!: string;

  @DateField('Expiry date', { optional: true })
  expiryDate?: string;

  /** Needed for a GST certificate when the seller has GST registrations in more than one state. */
  @IdField('GST registration', { optional: true })
  gstRegistrationId?: string;

  /** For a trademark certificate / brand authorisation letter. */
  @IdField('Brand', { optional: true })
  brandId?: string;
}
