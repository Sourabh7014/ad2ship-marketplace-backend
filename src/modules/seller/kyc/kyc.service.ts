import { Injectable, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApprovalStatus,
  BankAccountType,
  CategoryLevel,
  DocumentType,
  GstRegistrationType,
  NodeStatus,
  NodeType,
  OnboardingEventType,
  Prisma,
  SameDayStatus,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import {
  KycFileStorageService,
  UploadedFileLike,
} from '@/common/storage/kyc-file-storage.service';
import {
  ONBOARDING_STATUS_CODE,
  sellerStatusCode,
} from '@/common/enums/legacy-status-codes';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import {
  BUSINESS_TYPE_LABEL,
  DOCUMENT_TYPE_LABEL,
  GST_TYPE_LABEL,
  ONBOARDING_STATUS_LABEL,
  documentLabel,
  listToText,
  lowerFirst,
} from '@/common/messages/labels';
import {
  PAN_REGEX,
  PINCODE_REGEX,
  isKnownStateCode,
  maskIfAadhaar,
  normalizeId,
  stateCodeFromName,
  stateName,
  validateGstin,
} from '@/common/utils/india';
import {
  DEFAULT_AGREEMENT_VERSION,
  OnboardingSnapshot,
  SELLER_EDITABLE_STATUSES,
  SELLER_OPERATIONAL_EDIT_STATUSES,
  computeChecklist,
  loadOnboardingSnapshot,
  mapAgreement,
  mapBankAccount,
  mapDocument,
  mapGstRegistration,
  mapSellerCategory,
  mapWarehouse,
} from './onboarding-snapshot';
import { KycProfileDto } from './dto/kyc-profile.dto';
import { KycGstRegistrationDto } from './dto/kyc-gst-registration.dto';
import { DOCUMENT_TYPE_ALIASES, KycDocumentDto } from './dto/kyc-document.dto';
import { KycAccountDto } from './dto/kyc-account.dto';
import {
  KycWarehouseDto,
  SameDayRequestDto,
  UpdateWarehouseDto,
} from './dto/kyc-warehouse.dto';
import {
  KycAgreementDto,
  KycCategoriesDto,
  KycRequirementsQueryDto,
} from './dto/kyc-misc.dto';

export interface SellerContext {
  sellerId: bigint;
  userId: bigint;
}

type Tx = Prisma.TransactionClient;

interface EventExtra {
  fromStatus?: SellerOnboardingStatus;
  toStatus?: SellerOnboardingStatus;
  reason?: string;
  metadata?: Prisma.InputJsonValue;
}

const BRAND_DOCUMENT_TYPES: DocumentType[] = [
  DocumentType.TRADEMARK_CERTIFICATE,
  DocumentType.BRAND_AUTHORIZATION,
];
const SAME_DAY_REQUESTABLE: SameDayStatus[] = [
  SameDayStatus.NOT_REQUESTED,
  SameDayStatus.REJECTED,
  SameDayStatus.SUSPENDED,
];

/** "JAIPUR CITY" → "Jaipur City" (the pincode directory is upper-case). */
function titleCase(text: string | null | undefined): string {
  return (text ?? '')
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

const statusFields = (status: SellerOnboardingStatus) => ({
  onboardingStatus: ONBOARDING_STATUS_CODE[status],
  onboardingStatusKey: status,
  onboardingStatusLabel: ONBOARDING_STATUS_LABEL[status],
});

@Injectable()
export class SellerKycService {
  private readonly agreementVersion: string;
  private readonly bankCoolOffHours: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly storage: KycFileStorageService,
    config: ConfigService,
  ) {
    this.agreementVersion =
      config.get<string>('SELLER_AGREEMENT_VERSION') ||
      DEFAULT_AGREEMENT_VERSION;
    this.bankCoolOffHours = Number(
      config.get<string>('BANK_CHANGE_COOLOFF_HOURS') ?? 48,
    );
  }

  // ------------------------------------------------------------------ profile

  async saveProfile(ctx: SellerContext, dto: KycProfileDto) {
    const seller = await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    // email is lower-cased, phone normalised and PAN upper-cased by the DTO.
    const { email, phone } = dto;
    const pan = dto.panNumber ?? seller.pan;

    if (
      email !== seller.email &&
      (await this.prisma.seller.findFirst({
        where: { email, NOT: { id: seller.id } },
        select: { id: true },
      }))
    ) {
      throw new AppError('EMAIL_IN_USE', { field: 'email' });
    }
    if (pan && pan !== seller.pan) {
      if (
        await this.prisma.seller.findFirst({
          where: { pan, NOT: { id: seller.id } },
          select: { id: true },
        })
      ) {
        throw new AppError('PAN_IN_USE', { field: 'panNumber' });
      }
      const regs = await this.prisma.sellerGstRegistration.findMany({
        where: { sellerId: seller.id, gstin: { not: null } },
      });
      const mismatch = regs.find((r) => r.gstin?.slice(2, 12) !== pan);
      if (mismatch?.gstin)
        throw new AppError('PAN_CHANGE_BLOCKED', {
          params: { gstin: mismatch.gstin },
          field: 'panNumber',
        });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.seller.update({
        where: { id: seller.id },
        data: {
          legalName: dto.legalName,
          displayName: dto.displayName,
          email,
          phone,
          businessType: dto.businessType ?? seller.businessType,
          pan,
        },
      });
      if (dto.registeredAddress) {
        const a = dto.registeredAddress;
        const address = {
          addressLine1: a.addressLine1,
          addressLine2: a.addressLine2 || null,
          city: a.city,
          state: a.state,
          pincode: a.pincode,
        };
        await tx.sellerAddress.upsert({
          where: {
            sellerId_addressType: {
              sellerId: seller.id,
              addressType: 'REGISTERED',
            },
          },
          create: {
            sellerId: seller.id,
            addressType: 'REGISTERED',
            ...address,
          },
          update: address,
        });
      }
      await this.logEvent(tx, ctx, 'PROFILE_UPDATED');
      return row;
    });

    // Legacy single-GSTIN field from the old form → a REGULAR registration.
    if (dto.gstin) {
      const exists = await this.prisma.sellerGstRegistration.findFirst({
        where: { sellerId: seller.id, gstin: dto.gstin },
        select: { id: true },
      });
      if (!exists)
        await this.addGstRegistration(ctx, {
          type: GstRegistrationType.REGULAR,
          gstin: dto.gstin,
        });
    }

    return {
      message: successText('BUSINESS_DETAILS_SAVED'),
      data: {
        id: updated.id.toString(),
        legalName: updated.legalName,
        displayName: updated.displayName,
        email: updated.email,
        phone: updated.phone,
        businessType: updated.businessType,
        businessTypeLabel: updated.businessType
          ? BUSINESS_TYPE_LABEL[updated.businessType]
          : null,
        panNumber: updated.pan,
        gstin: dto.gstin ?? null,
        ...statusFields(updated.onboardingStatus),
        onboardingFee: Number(updated.onboardingFee),
      },
    };
  }

  // ------------------------------------------------------- GST registrations

  async listGstRegistrations(ctx: SellerContext) {
    const rows = await this.prisma.sellerGstRegistration.findMany({
      where: { sellerId: ctx.sellerId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapGstRegistration);
  }

  async addGstRegistration(ctx: SellerContext, dto: KycGstRegistrationDto) {
    const seller = await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const type = dto.type ?? GstRegistrationType.REGULAR;
    const existing = await this.prisma.sellerGstRegistration.findMany({
      where: { sellerId: seller.id },
    });

    if (existing.length && existing[0].type !== type) {
      throw new AppError('GST_TYPE_MISMATCH', {
        params: { type: GST_TYPE_LABEL[existing[0].type] },
        field: 'type',
      });
    }
    if (type === GstRegistrationType.UNREGISTERED_ENROLLED && existing.length) {
      throw new AppError('GST_ENROLLED_ONE_STATE', { field: 'type' });
    }

    let gstin: string | null = null;
    let enrolmentId: string | null = null;
    let stateCode: string;

    if (type === GstRegistrationType.UNREGISTERED_ENROLLED) {
      enrolmentId = dto.enrolmentId ?? '';
      if (!/^[A-Z0-9]{8,20}$/.test(enrolmentId))
        throw new AppError('ENROLMENT_ID_INVALID', { field: 'enrolmentId' });
      if (!dto.stateCode)
        throw new AppError('ENROLMENT_STATE_REQUIRED', { field: 'stateCode' });
      stateCode = dto.stateCode;
      const outside = await this.prisma.warehouse.count({
        where: { sellerId: seller.id, deletedAt: null, NOT: { stateCode } },
      });
      if (outside) throw new AppError('ENROLLED_WAREHOUSES_OUTSIDE_STATE');
    } else {
      if (!dto.gstin) throw new AppError('GSTIN_REQUIRED', { field: 'gstin' });
      const check = validateGstin(dto.gstin);
      if (!check.ok) throw new AppError(check.code, { field: 'gstin' });
      gstin = check.gstin;
      stateCode = check.stateCode;
      if (dto.stateCode && dto.stateCode !== stateCode)
        throw new AppError('GSTIN_STATE_MISMATCH', { field: 'stateCode' });
      if (seller.pan && check.pan !== seller.pan)
        throw new AppError('GSTIN_PAN_MISMATCH', { field: 'gstin' });
      if (
        await this.prisma.sellerGstRegistration.findUnique({
          where: { gstin },
          select: { id: true },
        })
      ) {
        throw new AppError('GSTIN_IN_USE', { field: 'gstin' });
      }
    }

    if (existing.some((r) => r.stateCode === stateCode)) {
      throw new AppError('GST_STATE_EXISTS', {
        params: { state: stateName(stateCode) ?? stateCode },
        field: gstin ? 'gstin' : 'stateCode',
      });
    }

    const reg = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerGstRegistration.create({
        data: {
          sellerId: seller.id,
          type,
          gstin,
          enrolmentId,
          stateCode,
          legalNameAsPerGst: dto.legalNameAsPerGst || null,
          tradeName: dto.tradeName || null,
        },
      });
      // Existing warehouses in this state now invoice under this registration.
      await tx.warehouse.updateMany({
        where: {
          sellerId: seller.id,
          stateCode,
          gstRegistrationId: null,
          deletedAt: null,
        },
        data: { gstRegistrationId: row.id },
      });
      await this.logEvent(tx, ctx, 'GST_REGISTRATION_ADDED', {
        metadata: { gstRegistrationId: row.id.toString(), type, stateCode },
      });
      return row;
    });

    return {
      message: successText(
        type === GstRegistrationType.UNREGISTERED_ENROLLED
          ? 'GST_ENROLMENT_ADDED'
          : 'GST_DETAILS_ADDED',
      ),
      data: mapGstRegistration(reg),
    };
  }

  async removeGstRegistration(ctx: SellerContext, id: bigint) {
    await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const reg = await this.prisma.sellerGstRegistration.findFirst({
      where: { id, sellerId: ctx.sellerId },
    });
    if (!reg) throw new AppError('GST_REGISTRATION_NOT_FOUND');
    if (reg.verificationStatus === VerificationStatus.VERIFIED)
      throw new AppError('GST_REGISTRATION_VERIFIED');

    await this.prisma.$transaction(async (tx) => {
      await tx.sellerGstRegistration.delete({ where: { id: reg.id } });
      await this.logEvent(tx, ctx, 'GST_REGISTRATION_REMOVED', {
        metadata: {
          gstin: reg.gstin,
          enrolmentId: reg.enrolmentId,
          stateCode: reg.stateCode,
        },
      });
    });
    return {
      message: successText('GST_DETAILS_REMOVED'),
      data: { id: reg.id.toString() },
    };
  }

  // --------------------------------------------------------------- documents

  async uploadDocumentFile(
    ctx: SellerContext,
    file: UploadedFileLike | undefined,
  ) {
    await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const stored = await this.storage.saveKycDocument(
      ctx.sellerId.toString(),
      file,
    );
    return { message: successText('FILE_UPLOADED'), data: stored };
  }

  async saveDocument(ctx: SellerContext, dto: KycDocumentDto) {
    const seller = await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const documentType =
      DOCUMENT_TYPE_ALIASES[dto.documentType] ??
      (dto.documentType as DocumentType);
    if (!(documentType in DOCUMENT_TYPE_LABEL))
      throw new AppError('DOCUMENT_TYPE_INVALID', { field: 'documentType' });

    // Only files this seller uploaded; type and size are read from disk, never trusted from the client.
    const file = await this.storage.inspectOwnedKycFile(
      seller.id.toString(),
      dto.fileKey,
    );

    let gstRegistrationId: bigint | null = null;
    let gstStateCode: string | null = null;
    if (documentType === DocumentType.GST_CERTIFICATE) {
      const regs = await this.prisma.sellerGstRegistration.findMany({
        where: {
          sellerId: seller.id,
          type: { not: GstRegistrationType.UNREGISTERED_ENROLLED },
        },
      });
      const reg = dto.gstRegistrationId
        ? regs.find((r) => r.id === BigInt(dto.gstRegistrationId as string))
        : regs.length === 1
          ? regs[0]
          : undefined;
      if (dto.gstRegistrationId && !reg)
        throw new AppError('GST_REGISTRATION_NOT_YOURS', {
          field: 'gstRegistrationId',
        });
      if (!reg) {
        throw regs.length
          ? new AppError('GST_CERTIFICATE_STATE_REQUIRED', {
              field: 'gstRegistrationId',
            })
          : new AppError('GST_DETAILS_FIRST', { field: 'documentType' });
      }
      gstRegistrationId = reg.id;
      gstStateCode = reg.stateCode;
    }

    let brandId: bigint | null = null;
    if (dto.brandId) {
      if (!BRAND_DOCUMENT_TYPES.includes(documentType))
        throw new AppError('BRAND_NOT_ALLOWED', { field: 'brandId' });
      const brand = await this.prisma.brand.findUnique({
        where: { id: BigInt(dto.brandId) },
        select: { id: true },
      });
      if (!brand) throw new AppError('BRAND_NOT_FOUND', { field: 'brandId' });
      brandId = brand.id;
    }

    // Aadhaar numbers are reduced to the last 4 digits before they reach the DB.
    let documentNumber = maskIfAadhaar(dto.documentNumber);
    if (documentType === DocumentType.PAN_CARD && documentNumber) {
      documentNumber = normalizeId(documentNumber);
      if (!PAN_REGEX.test(documentNumber))
        throw new AppError('PAN_INVALID', { field: 'documentNumber' });
      if (seller.pan && seller.pan !== documentNumber)
        throw new AppError('PAN_DOES_NOT_MATCH', { field: 'documentNumber' });
    }

    const label = documentLabel(documentType, stateName(gstStateCode));
    const { doc, unchanged } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.sellerDocument.findFirst({
        where: {
          sellerId: seller.id,
          documentType,
          gstRegistrationId,
          brandId,
          isCurrent: true,
        },
      });
      if (current?.fileKey === file.fileKey)
        return { doc: current, unchanged: true }; // same file sent again
      if (current)
        await tx.sellerDocument.update({
          where: { id: current.id },
          data: { isCurrent: false },
        });
      const created = await tx.sellerDocument.create({
        data: {
          sellerId: seller.id,
          documentType,
          documentNumber,
          fileKey: file.fileKey,
          fileMime: file.fileMime,
          fileSizeBytes: file.fileSizeBytes,
          gstRegistrationId,
          brandId,
          version: (current?.version ?? 0) + 1,
          expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null,
          uploadedById: ctx.userId,
        },
      });
      await this.logEvent(tx, ctx, 'DOCUMENT_UPLOADED', {
        metadata: {
          documentId: created.id.toString(),
          documentType,
          version: created.version,
        },
      });
      return { doc: created, unchanged: false };
    });

    return {
      message: successText(
        unchanged ? 'DOCUMENT_ALREADY_SAVED' : 'DOCUMENT_SAVED',
        { document: label },
      ),
      data: mapDocument(doc),
    };
  }

  // ------------------------------------------------------------ bank account

  async saveAccount(ctx: SellerContext, dto: KycAccountDto) {
    const seller = await this.sellerForEdit(
      ctx,
      SELLER_OPERATIONAL_EDIT_STATUSES,
    );
    // Account number (digits only) and IFSC (upper-case) are normalised and validated by the DTO.
    const { accountNumber, ifscCode } = dto;
    const accountNumberHash = this.crypto.blindIndex(accountNumber);

    const same = await this.prisma.sellerBankAccount.findFirst({
      where: {
        sellerId: seller.id,
        accountNumberHash,
        ifscCode,
        supersededAt: null,
        verificationStatus: { not: VerificationStatus.REJECTED },
      },
    });
    if (same)
      return {
        message: successText('BANK_ACCOUNT_ALREADY_SAVED'),
        data: mapBankAccount(same),
      };

    const afterApproval =
      seller.onboardingStatus === SellerOnboardingStatus.APPROVED;
    const account = await this.prisma.$transaction(async (tx) => {
      // Replace any not-yet-verified account. A verified primary keeps receiving payouts
      // until the new account is verified by an admin.
      await tx.sellerBankAccount.updateMany({
        where: { sellerId: seller.id, supersededAt: null, isPrimary: false },
        data: { supersededAt: new Date() },
      });
      const row = await tx.sellerBankAccount.create({
        data: {
          sellerId: seller.id,
          beneficiaryName: dto.beneficiaryName,
          bankName: dto.bankName,
          ifscCode,
          accountType: dto.accountType ?? BankAccountType.CURRENT,
          accountNumberEncrypted: this.crypto.encrypt(accountNumber),
          accountNumberLast4: accountNumber.slice(-4),
          accountNumberHash,
          createdById: ctx.userId,
        },
      });
      await this.logEvent(tx, ctx, 'BANK_ACCOUNT_ADDED', {
        metadata: {
          bankAccountId: row.id.toString(),
          last4: row.accountNumberLast4,
          afterApproval,
        },
      });
      return row;
    });

    return {
      message: afterApproval
        ? successText('BANK_ACCOUNT_CHANGE_SAVED', {
            hours: this.bankCoolOffHours,
          })
        : successText('BANK_ACCOUNT_SAVED'),
      data: mapBankAccount(account),
    };
  }

  // -------------------------------------------------------------- warehouses

  async saveWarehouse(ctx: SellerContext, dto: KycWarehouseDto) {
    const seller = await this.sellerForEdit(
      ctx,
      SELLER_OPERATIONAL_EDIT_STATUSES,
    );

    // The same location saved again (e.g. a re-submitted form) updates that row instead of duplicating it.
    const duplicate = await this.prisma.warehouse.findFirst({
      where: {
        sellerId: seller.id,
        deletedAt: null,
        pincode: dto.pincode,
        addressLine1: { equals: dto.addressLine1, mode: 'insensitive' },
      },
    });
    if (duplicate) return this.updateWarehouse(ctx, duplicate.id, dto);

    const stateCode = this.resolveStateCode(dto.stateCode, dto.state);
    const gstRegistrationId = await this.gstRegistrationForState(
      seller.id,
      stateCode,
    );
    this.assertGeoPair(dto.latitude, dto.longitude);
    this.assertOpenBeforeClose(
      dto.openTime ?? '10:00',
      dto.closeTime ?? '20:00',
    );

    const warehouse = await this.prisma.$transaction(async (tx) => {
      const count = await tx.warehouse.count({
        where: { sellerId: seller.id, deletedAt: null },
      });
      const isDefault = dto.isDefault ?? count === 0;
      if (isDefault)
        await tx.warehouse.updateMany({
          where: { sellerId: seller.id, isDefault: true },
          data: { isDefault: false },
        });
      const row = await tx.warehouse.create({
        data: {
          sellerId: seller.id,
          gstRegistrationId,
          type: dto.type ?? NodeType.SELLER_WAREHOUSE,
          name:
            dto.warehouseName ||
            `${seller.displayName} ${count === 0 ? 'Primary' : `Location ${count + 1}`}`,
          code: this.warehouseCode(seller.id),
          contactName: dto.contactPerson,
          contactPhone: dto.contactPhone,
          addressLine1: dto.addressLine1,
          addressLine2: dto.addressLine2 || null,
          landmark: dto.landmark || null,
          city: dto.city,
          state: dto.state,
          stateCode,
          pincode: dto.pincode,
          country: dto.country ?? 'IN',
          latitude: dto.latitude ?? null,
          longitude: dto.longitude ?? null,
          isDefault,
          isPickupEnabled: dto.isPickupEnabled ?? true,
          isReturnEnabled: dto.isReturnEnabled ?? true,
          openTime: dto.openTime,
          closeTime: dto.closeTime,
          weeklyOffDays: dto.weeklyOffDays ?? [],
        },
      });
      await this.logEvent(tx, ctx, 'WAREHOUSE_SAVED', {
        metadata: { warehouseId: row.id.toString(), created: true },
      });
      return row;
    });
    return {
      message: successText('WAREHOUSE_SAVED'),
      data: mapWarehouse(warehouse),
    };
  }

  async listWarehouses(ctx: SellerContext) {
    const rows = await this.prisma.warehouse.findMany({
      where: { sellerId: ctx.sellerId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(mapWarehouse);
  }

  async updateWarehouse(
    ctx: SellerContext,
    id: bigint,
    dto: UpdateWarehouseDto,
  ) {
    const seller = await this.sellerForEdit(
      ctx,
      SELLER_OPERATIONAL_EDIT_STATUSES,
    );
    const current = await this.prisma.warehouse.findFirst({
      where: { id, sellerId: seller.id, deletedAt: null },
    });
    if (!current) throw new AppError('WAREHOUSE_NOT_FOUND');
    if (dto.isDefault === false && current.isDefault)
      throw new AppError('WAREHOUSE_DEFAULT_REQUIRED', { field: 'isDefault' });

    const state = dto.state ?? current.state;
    const stateCode =
      dto.state !== undefined || dto.stateCode !== undefined
        ? this.resolveStateCode(dto.stateCode, state)
        : current.stateCode;
    const gstRegistrationId =
      stateCode !== current.stateCode
        ? await this.gstRegistrationForState(seller.id, stateCode)
        : current.gstRegistrationId;

    const currentLat = current.latitude?.toNumber() ?? null;
    const currentLng = current.longitude?.toNumber() ?? null;
    const latitude = dto.latitude ?? currentLat;
    const longitude = dto.longitude ?? currentLng;
    this.assertGeoPair(latitude, longitude);
    const openTime = dto.openTime ?? current.openTime;
    const closeTime = dto.closeTime ?? current.closeTime;
    this.assertOpenBeforeClose(openTime, closeTime);

    const addressLine1 = dto.addressLine1 ?? current.addressLine1;
    const city = dto.city ?? current.city;
    const pincode = dto.pincode ?? current.pincode;
    const locationChanged =
      addressLine1 !== current.addressLine1 ||
      city !== current.city ||
      state !== current.state ||
      pincode !== current.pincode ||
      latitude !== currentLat ||
      longitude !== currentLng;
    const reverify = locationChanged && current.status === NodeStatus.ACTIVE;
    const pauseSameDay =
      locationChanged && current.sameDayStatus === SameDayStatus.APPROVED;

    const warehouse = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.warehouse.updateMany({
          where: { sellerId: seller.id, isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }
      const row = await tx.warehouse.update({
        where: { id },
        data: {
          name: dto.warehouseName || undefined,
          contactName: dto.contactPerson || undefined,
          contactPhone: dto.contactPhone,
          addressLine1,
          addressLine2:
            dto.addressLine2 !== undefined
              ? dto.addressLine2 || null
              : undefined,
          landmark:
            dto.landmark !== undefined ? dto.landmark || null : undefined,
          city,
          state,
          stateCode,
          pincode,
          latitude,
          longitude,
          gstRegistrationId,
          isDefault: dto.isDefault,
          isPickupEnabled: dto.isPickupEnabled,
          isReturnEnabled: dto.isReturnEnabled,
          openTime,
          closeTime,
          weeklyOffDays: dto.weeklyOffDays,
          // A moved warehouse must be verified again, and loses same-day until re-approved.
          ...(reverify
            ? {
                status: NodeStatus.PENDING_VERIFICATION,
                verifiedAt: null,
                verifiedById: null,
              }
            : {}),
          ...(pauseSameDay
            ? {
                sameDayStatus: SameDayStatus.SUSPENDED,
                sameDayDecisionReason:
                  'The warehouse location changed, so same-day delivery needs to be approved again.',
              }
            : {}),
        },
      });
      await this.logEvent(tx, ctx, 'WAREHOUSE_SAVED', {
        metadata: { warehouseId: id.toString(), locationChanged },
      });
      return row;
    });

    const message = pauseSameDay
      ? successText('WAREHOUSE_UPDATED_SAME_DAY_PAUSED')
      : reverify
        ? successText('WAREHOUSE_UPDATED_REVERIFY')
        : successText('WAREHOUSE_UPDATED');
    return { message, data: mapWarehouse(warehouse) };
  }

  /** Same-day program request for one verified warehouse; an admin approves it. */
  async requestSameDay(ctx: SellerContext, id: bigint, dto: SameDayRequestDto) {
    const seller = await this.getSeller(ctx);
    if (seller.onboardingStatus !== SellerOnboardingStatus.APPROVED)
      throw new AppError('SAME_DAY_NEEDS_APPROVAL');
    const wh = await this.prisma.warehouse.findFirst({
      where: { id, sellerId: seller.id, deletedAt: null },
    });
    if (!wh) throw new AppError('WAREHOUSE_NOT_FOUND');
    if (wh.status !== NodeStatus.ACTIVE)
      throw new AppError('WAREHOUSE_NOT_VERIFIED');
    if (!SAME_DAY_REQUESTABLE.includes(wh.sameDayStatus)) {
      throw new AppError(
        wh.sameDayStatus === SameDayStatus.APPROVED
          ? 'SAME_DAY_ALREADY_ACTIVE'
          : 'SAME_DAY_ALREADY_REQUESTED',
      );
    }

    const hasPin = wh.latitude !== null && wh.longitude !== null;
    if (hasPin && (dto.latitude !== undefined || dto.longitude !== undefined)) {
      throw new AppError('SAME_DAY_LOCATION_EXISTS', { field: 'latitude' });
    }
    const latitude = wh.latitude?.toNumber() ?? dto.latitude;
    const longitude = wh.longitude?.toNumber() ?? dto.longitude;
    if (latitude === undefined || longitude === undefined)
      throw new AppError('SAME_DAY_LOCATION_REQUIRED', { field: 'latitude' });
    if (!(dto.cutoff > wh.openTime && dto.cutoff < wh.closeTime)) {
      throw new AppError('SAME_DAY_CUTOFF_OUTSIDE_HOURS', {
        params: { open: wh.openTime, close: wh.closeTime },
        field: 'cutoff',
      });
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.warehouse.update({
        where: { id },
        data: {
          latitude,
          longitude,
          sameDayStatus: SameDayStatus.REQUESTED,
          sameDayCutoff: dto.cutoff,
          sameDayDailyCapacity: dto.dailyCapacity,
          sameDayHandlingMinutes:
            dto.handlingMinutes ?? wh.sameDayHandlingMinutes,
          sameDayDecisionReason: null,
        },
      });
      await this.logEvent(tx, ctx, 'SAME_DAY_REQUESTED', {
        metadata: {
          warehouseId: id.toString(),
          cutoff: dto.cutoff,
          dailyCapacity: dto.dailyCapacity,
        },
      });
      return updated;
    });
    return {
      message: successText('SAME_DAY_REQUESTED'),
      data: mapWarehouse(row),
    };
  }

  // -------------------------------------------------------------- categories

  async categoryOptions() {
    const rows = await this.prisma.category.findMany({
      where: {
        isActive: true,
        level: { in: [CategoryLevel.MASTER, CategoryLevel.SUB] },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows
      .filter((r) => r.level === CategoryLevel.MASTER)
      .map((m) => ({
        id: m.id.toString(),
        name: m.name,
        slug: m.slug,
        children: rows
          .filter((c) => c.parentId === m.id)
          .map((c) => ({ id: c.id.toString(), name: c.name, slug: c.slug })),
      }));
  }

  async requestCategories(ctx: SellerContext, dto: KycCategoriesDto) {
    const seller = await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const ids = [...new Set(dto.categoryIds)].map((v) => BigInt(v));
    const found = await this.prisma.category.findMany({
      where: {
        id: { in: ids },
        isActive: true,
        level: { in: [CategoryLevel.MASTER, CategoryLevel.SUB] },
      },
      select: { id: true },
    });
    if (found.length !== ids.length)
      throw new AppError('CATEGORY_NOT_AVAILABLE', { field: 'categoryIds' });

    await this.prisma.$transaction(async (tx) => {
      // The request is the full selection: drop pending ones the seller un-ticked.
      await tx.sellerCategory.deleteMany({
        where: {
          sellerId: seller.id,
          approvalStatus: ApprovalStatus.PENDING,
          categoryId: { notIn: ids },
        },
      });
      await tx.sellerCategory.createMany({
        data: ids.map((categoryId) => ({ sellerId: seller.id, categoryId })),
        skipDuplicates: true,
      });
      await this.logEvent(tx, ctx, 'CATEGORIES_REQUESTED', {
        metadata: { categoryIds: ids.map(String) },
      });
    });

    const rows = await this.prisma.sellerCategory.findMany({
      where: { sellerId: seller.id },
      include: { category: true },
      orderBy: { createdAt: 'asc' },
    });
    return {
      message: successText('CATEGORIES_SAVED'),
      data: rows.map(mapSellerCategory),
    };
  }

  // --------------------------------------------------------------- agreement

  currentAgreement() {
    return { agreementVersion: this.agreementVersion };
  }

  async acceptAgreement(
    ctx: SellerContext,
    dto: KycAgreementDto,
    meta: { ip?: string; userAgent?: string },
  ) {
    const seller = await this.getSeller(ctx);
    if (seller.onboardingStatus === SellerOnboardingStatus.REJECTED)
      throw new AppError('KYC_REJECTED');
    if (dto.agreementVersion !== this.agreementVersion) {
      throw new AppError('AGREEMENT_OUTDATED', {
        params: { version: this.agreementVersion },
        field: 'agreementVersion',
      });
    }
    const key = {
      sellerId_agreementVersion: {
        sellerId: seller.id,
        agreementVersion: dto.agreementVersion,
      },
    };
    const existing = await this.prisma.sellerAgreement.findUnique({
      where: key,
    });
    if (existing)
      return {
        message: successText('AGREEMENT_ALREADY_ACCEPTED'),
        data: mapAgreement(existing),
      };

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.sellerAgreement.create({
        data: {
          sellerId: seller.id,
          agreementVersion: dto.agreementVersion,
          acceptedById: ctx.userId,
          ipAddress: meta.ip?.slice(0, 45) ?? null,
          userAgent: meta.userAgent?.slice(0, 500) ?? null,
        },
      });
      await this.logEvent(tx, ctx, 'AGREEMENT_ACCEPTED', {
        metadata: { agreementVersion: dto.agreementVersion },
      });
      return created;
    });
    return {
      message: successText('AGREEMENT_ACCEPTED'),
      data: mapAgreement(row),
    };
  }

  // ----------------------------------------------------- requirements/status

  async getRequirements(ctx: SellerContext, query: KycRequirementsQueryDto) {
    const s = await this.snapshotOrThrow(ctx.sellerId);
    const businessType = query.businessType ?? s.seller.businessType;
    const gstType = query.gstType ?? s.gstType;
    const header = {
      businessType,
      businessTypeLabel: businessType
        ? BUSINESS_TYPE_LABEL[businessType]
        : null,
      gstType,
      gstTypeLabel: gstType ? GST_TYPE_LABEL[gstType] : null,
    };
    if (!businessType || !gstType) {
      return {
        ...header,
        documents: [],
        note: 'Choose your business type and add your GST details to see the documents you need.',
      };
    }
    const rows = await this.prisma.kycDocumentRequirement.findMany({
      where: { businessType, gstType },
      orderBy: { id: 'asc' },
    });
    return {
      ...header,
      documents: rows.map((r) => ({
        documentType: r.documentType,
        label: DOCUMENT_TYPE_LABEL[r.documentType],
        isMandatory: r.isMandatory,
        perGstRegistration: r.perGstRegistration,
        note: r.note,
      })),
    };
  }

  async getStatus(ctx: SellerContext) {
    const s = await this.snapshotOrThrow(ctx.sellerId);
    const { seller } = s;
    const { checklist, steps, missingDocuments, requirementsConfigured } =
      computeChecklist(s, this.agreementVersion);
    const events = await this.prisma.sellerOnboardingEvent.findMany({
      where: { sellerId: seller.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    const accepted =
      seller.agreements.find(
        (a) => a.agreementVersion === this.agreementVersion,
      ) ?? null;
    const registered =
      seller.addresses.find((a) => a.addressType === 'REGISTERED') ?? null;
    const onboardingFee = Number(seller.onboardingFee);

    return {
      ...statusFields(seller.onboardingStatus),
      canEdit: SELLER_EDITABLE_STATUSES.includes(seller.onboardingStatus),
      sellerStatus: sellerStatusCode(seller.accountStatus),
      status: sellerStatusCode(seller.accountStatus),
      accountStatus: seller.accountStatus,
      decisionReason: seller.decisionReason,
      onboardingFee,
      profile: {
        legalName: seller.legalName,
        displayName: seller.displayName,
        email: seller.email,
        phone: seller.phone,
        businessType: seller.businessType,
        businessTypeLabel: seller.businessType
          ? BUSINESS_TYPE_LABEL[seller.businessType]
          : null,
        category: seller.sellerCategories[0]?.category.name ?? null,
        panNumber: seller.pan ?? '',
        gstin: seller.gstRegistrations.find((g) => g.gstin)?.gstin ?? '',
        onboardingFee,
        registeredAddress: registered && {
          addressLine1: registered.addressLine1,
          addressLine2: registered.addressLine2,
          city: registered.city,
          state: registered.state,
          pincode: registered.pincode,
        },
      },
      checklist,
      steps,
      requirementsConfigured,
      missingDocuments,
      gstRegistrations: seller.gstRegistrations.map(mapGstRegistration),
      documents: seller.documents.map(mapDocument),
      bankAccount: seller.bankAccounts[0]
        ? mapBankAccount(seller.bankAccounts[0])
        : null,
      bankAccounts: seller.bankAccounts.map(mapBankAccount),
      warehouses: seller.warehouses.map(mapWarehouse),
      // Old response shape: warehouses used to be seller_addresses rows.
      addresses: seller.warehouses.map((w) => ({
        id: w.id.toString(),
        warehouseName: w.name,
        addressType: 'WAREHOUSE',
        addressLine1: w.addressLine1,
        city: w.city,
        state: w.state,
        pincode: w.pincode,
      })),
      categories: seller.sellerCategories.map(mapSellerCategory),
      agreement: {
        requiredVersion: this.agreementVersion,
        accepted: Boolean(accepted),
        acceptedAt: accepted?.acceptedAt ?? null,
      },
      recentEvents: events.map((e) => ({
        id: e.id.toString(),
        eventType: e.eventType,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        newStatus: e.toStatus,
        reason: e.reason,
        createdAt: e.createdAt,
      })),
    };
  }

  async submitKyc(ctx: SellerContext) {
    const s = await this.snapshotOrThrow(ctx.sellerId);
    const from = s.seller.onboardingStatus;
    if (!SELLER_EDITABLE_STATUSES.includes(from)) {
      throw new AppError(
        from === SellerOnboardingStatus.APPROVED
          ? 'KYC_ALREADY_APPROVED'
          : from === SellerOnboardingStatus.REJECTED
            ? 'KYC_REJECTED'
            : 'KYC_ALREADY_SUBMITTED',
      );
    }

    const { checklist, steps, missingDocuments, requirementsConfigured } =
      computeChecklist(s, this.agreementVersion);
    if (checklist.profile && checklist.gst && !requirementsConfigured)
      throw new AppError('KYC_RULES_NOT_CONFIGURED');
    if (!checklist.readyToSubmit) {
      const pending = steps.filter((step) => !step.done);
      throw new AppError('KYC_INCOMPLETE', {
        params: {
          steps: listToText(pending.map((step) => step.label)),
          documents: listToText(missingDocuments.map((m) => m.label)),
        },
        details: {
          pendingSteps: pending.map((step) => step.key),
          missingDocuments,
        },
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // Conditional update: two parallel submits cannot both pass.
      const res = await tx.seller.updateMany({
        where: {
          id: s.seller.id,
          onboardingStatus: { in: SELLER_EDITABLE_STATUSES },
        },
        data: {
          onboardingStatus: SellerOnboardingStatus.SUBMITTED,
          submittedAt: new Date(),
        },
      });
      if (res.count !== 1) throw new AppError('STATUS_CHANGED');
      await this.logEvent(tx, ctx, 'SUBMITTED', {
        fromStatus: from,
        toStatus: SellerOnboardingStatus.SUBMITTED,
        reason: 'Seller submitted KYC for verification',
      });
    });

    return {
      message: successText('KYC_SUBMITTED'),
      data: statusFields(SellerOnboardingStatus.SUBMITTED),
    };
  }

  /**
   * City / state for a pincode, from the courier pincode directory (zone_mapping), to pre-fill forms.
   * `serviceable` only means "a courier lists this pincode" — live serviceability still has to come
   * from the ad2ship logistics platform.
   */
  async getPincodeInfo(pincode: string) {
    if (!PINCODE_REGEX.test(pincode))
      throw new AppError('PINCODE_INVALID', { field: 'pincode' });
    const row = await this.prisma.zoneMapping.findFirst({
      where: { pincode, city: { not: null }, state: { not: null } },
      select: { city: true, state: true, pickerZone: true },
    });
    const city = titleCase(row?.city);
    const state = titleCase(row?.state);
    return {
      pincode,
      city,
      state,
      stateCode: state ? stateCodeFromName(state) : null,
      pickerZone: row?.pickerZone ?? null,
      serviceable: Boolean(row),
      country: 'India',
    };
  }

  /**
   * A seller's own current KYC file. `ref` is a document id, or a document type
   * (PAN_CARD, PAN …) when the seller has exactly one current document of that type.
   */
  async getOwnDocumentFile(ctx: SellerContext, ref: string) {
    const doc = await this.findOwnCurrentDocument(ctx, ref);
    const stream = await this.storage.openForRead(doc.fileKey);
    const ext = doc.fileKey.split('.').pop();
    return new StreamableFile(stream, {
      type: doc.fileMime ?? 'application/octet-stream',
      disposition: `inline; filename="${doc.documentType.toLowerCase()}-v${doc.version}.${ext}"`,
    });
  }

  /**
   * Withdraws a current, not-yet-verified document while KYC is editable. The row and the file
   * are kept for the audit trail (is_current = false); the checklist will ask for it again.
   */
  async removeDocument(ctx: SellerContext, ref: string) {
    await this.sellerForEdit(ctx, SELLER_EDITABLE_STATUSES);
    const doc = await this.findOwnCurrentDocument(ctx, ref);
    const label = documentLabel(doc.documentType);
    if (doc.verificationStatus === VerificationStatus.VERIFIED)
      throw new AppError('DOCUMENT_VERIFIED_LOCKED', {
        params: { document: label },
      });

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sellerDocument.updateMany({
        where: { id: doc.id, isCurrent: true },
        data: { isCurrent: false },
      });
      if (count === 0) throw new AppError('STATUS_CHANGED');
      await this.logEvent(tx, ctx, OnboardingEventType.DOCUMENT_REMOVED, {
        metadata: {
          documentId: doc.id.toString(),
          documentType: doc.documentType,
          version: doc.version,
        },
      });
    });
    return {
      message: successText('DOCUMENT_REMOVED', { document: label }),
      data: { id: doc.id.toString(), documentType: doc.documentType },
    };
  }

  private async findOwnCurrentDocument(ctx: SellerContext, ref: string) {
    const raw = (ref ?? '').trim();
    if (/^[1-9][0-9]{0,17}$/.test(raw)) {
      const doc = await this.prisma.sellerDocument.findFirst({
        where: { id: BigInt(raw), sellerId: ctx.sellerId, isCurrent: true },
      });
      if (!doc) throw new AppError('DOCUMENT_NOT_FOUND');
      return doc;
    }
    const key = raw.toUpperCase().replace(/[\s-]+/g, '_');
    const documentType =
      DOCUMENT_TYPE_ALIASES[key] ??
      (key in DOCUMENT_TYPE_LABEL ? (key as DocumentType) : null);
    if (!documentType) throw new AppError('DOCUMENT_NOT_FOUND');
    const docs = await this.prisma.sellerDocument.findMany({
      where: { sellerId: ctx.sellerId, documentType, isCurrent: true },
      take: 2,
    });
    if (docs.length === 0) throw new AppError('DOCUMENT_NOT_FOUND');
    if (docs.length > 1)
      throw new AppError('DOCUMENT_AMBIGUOUS', {
        params: { document: lowerFirst(documentLabel(documentType)) },
      });
    return docs[0];
  }

  // ----------------------------------------------------------------- helpers

  private async getSeller(ctx: SellerContext) {
    const seller = await this.prisma.seller.findFirst({
      where: { id: ctx.sellerId, deletedAt: null },
    });
    if (!seller) throw new AppError('SELLER_NOT_FOUND');
    return seller;
  }

  /** Loads the seller and enforces the KYC state machine for seller-side edits. */
  private async sellerForEdit(
    ctx: SellerContext,
    allowed: SellerOnboardingStatus[],
  ) {
    const seller = await this.getSeller(ctx);
    if (!allowed.includes(seller.onboardingStatus)) {
      const status = seller.onboardingStatus;
      throw new AppError(
        status === SellerOnboardingStatus.APPROVED
          ? 'KYC_ALREADY_APPROVED'
          : status === SellerOnboardingStatus.REJECTED
            ? 'KYC_REJECTED'
            : 'KYC_UNDER_REVIEW',
      );
    }
    return seller;
  }

  private async snapshotOrThrow(sellerId: bigint): Promise<OnboardingSnapshot> {
    const s = await loadOnboardingSnapshot(this.prisma, sellerId);
    if (!s) throw new AppError('SELLER_NOT_FOUND');
    return s;
  }

  private logEvent(
    tx: Tx,
    ctx: SellerContext,
    eventType: OnboardingEventType,
    extra: EventExtra = {},
  ) {
    return tx.sellerOnboardingEvent.create({
      data: {
        sellerId: ctx.sellerId,
        eventType,
        actorId: ctx.userId,
        fromStatus: extra.fromStatus ?? null,
        toStatus: extra.toStatus ?? null,
        reason: extra.reason ?? null,
        metadata: extra.metadata,
      },
    });
  }

  private resolveStateCode(
    stateCode: string | undefined,
    stateNameText: string,
  ): string | null {
    if (stateCode) {
      if (!isKnownStateCode(stateCode))
        throw new AppError('STATE_INVALID', { field: 'stateCode' });
      return stateCode;
    }
    return stateCodeFromName(stateNameText);
  }

  /** Links a warehouse to the GST registration of its state; sellers without GST stay inside their one state. */
  private async gstRegistrationForState(
    sellerId: bigint,
    stateCode: string | null,
  ): Promise<bigint | null> {
    const regs = await this.prisma.sellerGstRegistration.findMany({
      where: { sellerId },
      select: { id: true, type: true, stateCode: true },
    });
    const enrolled = regs.find(
      (r) => r.type === GstRegistrationType.UNREGISTERED_ENROLLED,
    );
    if (enrolled && stateCode !== enrolled.stateCode) {
      throw new AppError('ENROLLED_STATE_ONLY', {
        params: { state: stateName(enrolled.stateCode) ?? enrolled.stateCode },
        field: 'state',
      });
    }
    return regs.find((r) => r.stateCode === stateCode)?.id ?? null;
  }

  private assertGeoPair(lat?: number | null, lng?: number | null) {
    if (
      (lat === undefined || lat === null) !==
      (lng === undefined || lng === null)
    ) {
      throw new AppError('LOCATION_INCOMPLETE', { field: 'latitude' });
    }
  }

  private assertOpenBeforeClose(openTime: string, closeTime: string) {
    if (openTime >= closeTime)
      throw new AppError('OPENING_AFTER_CLOSING', { field: 'openTime' });
  }

  private warehouseCode(sellerId: bigint): string {
    return `WH${sellerId}-${randomBytes(3).toString('hex').toUpperCase()}`;
  }
}
