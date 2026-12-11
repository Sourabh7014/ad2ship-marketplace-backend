/// <reference types="jest" />

import { StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DocumentType,
  GstRegistrationType,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Readable } from 'node:stream';
import type { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import type { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { gstinChecksumChar } from '@/common/utils/india';
import type { PrismaService } from '@/database/prisma.service';
import { SellerKycService } from './kyc/kyc.service';
import { KycProfileDto } from './kyc/dto/kyc-profile.dto';
import { KycWarehouseDto } from './kyc/dto/kyc-warehouse.dto';
import { CategoryQueryDto } from './taxonomy/taxonomy.dto';

/** Fixed UUIDs for fixtures: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const SELLER_ID = '0193f2a4-5b6c-7d8e-9f01-23456789abcd';
const ctx = { sellerId: SELLER_ID, userId: uid(2) };
const PAN = 'ABCDE1234F';

/** A GSTIN with a valid check digit for this state + PAN. */
const gstinFor = (stateCode: string, pan: string) => {
  const first14 = `${stateCode}${pan}1Z`;
  return first14 + gstinChecksumChar(first14);
};

const sellerRow = (over: Record<string, unknown> = {}) => ({
  id: SELLER_ID,
  legalName: 'Asha Textiles Pvt Ltd',
  displayName: 'Asha Textiles',
  email: 'asha@example.com',
  phone: '9876543210',
  businessType: 'PROPRIETORSHIP',
  pan: PAN,
  onboardingStatus: SellerOnboardingStatus.DRAFT,
  deletedAt: null,
  ...over,
});

/** The Prisma calls SellerKycService makes, as jest mocks; $transaction runs on the same mocks. */
function makeDb() {
  const db = {
    seller: {
      // By id → this seller; any other lookup (email / PAN taken?) → nobody.
      findFirst: jest.fn(({ where }: { where: { id?: string } }) =>
        Promise.resolve(where.id ? sellerRow() : null),
      ),
      update: jest.fn(({ data }: { data: object }) =>
        Promise.resolve({ ...sellerRow(), ...data }),
      ),
    },
    sellerAddress: { upsert: jest.fn() },
    sellerGstRegistration: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }: { data: object }) =>
        Promise.resolve({ id: uid(40), ...data }),
      ),
    },
    sellerDocument: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    warehouse: {
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn(),
      create: jest.fn(({ data }: { data: object }) =>
        Promise.resolve({ id: uid(30), ...data }),
      ),
    },
    sellerOnboardingEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) =>
    fn(db),
  );
  return db;
}

const storage = {
  openForRead: jest.fn(() => Promise.resolve(Readable.from(['%PDF-1.7']))),
};

const kycService = (db: ReturnType<typeof makeDb>) =>
  new SellerKycService(
    db as unknown as PrismaService,
    {} as FieldEncryptionService,
    storage as unknown as KycFileStorageService,
    { get: () => undefined } as unknown as ConfigService,
  );

const profileDto = (over: Partial<KycProfileDto> = {}): KycProfileDto => ({
  legalName: 'Asha Textiles Pvt Ltd',
  displayName: 'Asha Textiles',
  email: 'asha@example.com',
  phone: '9876543210',
  ...over,
});

const pdfDocument = {
  id: uid(5),
  sellerId: SELLER_ID,
  documentType: DocumentType.PAN_CARD,
  version: 1,
  isCurrent: true,
  verificationStatus: VerificationStatus.PENDING,
  fileKey: `sellers/${SELLER_ID}/kyc/${uid(6)}.pdf`,
  fileMime: 'application/pdf',
};

describe('Seller API', () => {
  describe('POST /seller/kyc/warehouse, POST /seller/warehouses', () => {
    it('gives the warehouse a code that fits warehouses.code (VarChar 40)', async () => {
      const db = makeDb();
      const dto: KycWarehouseDto = {
        contactPerson: 'Ravi Kumar',
        contactPhone: '9876543210',
        addressLine1: '12 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      };

      const { data } = await kycService(db).saveWarehouse(ctx, dto);

      expect(data.code.length).toBeLessThanOrEqual(40);
      expect(data.code).toMatch(/^WH-23456789ABCD-[0-9A-F]{8}$/);
      expect(data).toMatchObject({
        stateCode: '08',
        isDefault: true,
        name: 'Asha Textiles Primary',
      });
    });
  });

  describe('GET /seller/kyc/documents/:ref/file, DELETE /seller/kyc/documents/:ref', () => {
    it('finds the document by its UUID, in any case', async () => {
      const db = makeDb();
      db.sellerDocument.findFirst.mockResolvedValue(pdfDocument);

      const { data } = await kycService(db).removeDocument(
        ctx,
        uid(5).toUpperCase(),
      );

      expect(db.sellerDocument.findFirst).toHaveBeenCalledWith({
        where: { id: uid(5), sellerId: SELLER_ID, isCurrent: true },
      });
      expect(db.sellerDocument.findMany).not.toHaveBeenCalled();
      expect(data.id).toBe(uid(5));
      expect(db.sellerDocument.updateMany).toHaveBeenCalledWith({
        where: { id: uid(5), isCurrent: true },
        data: { isCurrent: false },
      });
    });

    it('streams the file found by UUID', async () => {
      const db = makeDb();
      db.sellerDocument.findFirst.mockResolvedValue(pdfDocument);

      const file = await kycService(db).getOwnDocumentFile(ctx, uid(5));

      expect(file).toBeInstanceOf(StreamableFile);
      expect(storage.openForRead).toHaveBeenCalledWith(pdfDocument.fileKey);
    });

    it('still finds a document by its type name ("pan")', async () => {
      const db = makeDb();
      db.sellerDocument.findMany.mockResolvedValue([pdfDocument]);

      await kycService(db).getOwnDocumentFile(ctx, 'pan');

      expect(db.sellerDocument.findMany).toHaveBeenCalledWith({
        where: {
          sellerId: SELLER_ID,
          documentType: DocumentType.PAN_CARD,
          isCurrent: true,
        },
        take: 2,
      });
    });
  });

  describe('POST /seller/kyc/profile with the legacy gstin field', () => {
    it('rejects a GSTIN of another PAN before saving anything', async () => {
      const db = makeDb();

      await expect(
        kycService(db).saveProfile(
          ctx,
          profileDto({ gstin: gstinFor('08', 'ZZZZZ9999Z') }),
        ),
      ).rejects.toMatchObject({ code: 'GSTIN_PAN_MISMATCH' });

      expect(db.$transaction).not.toHaveBeenCalled();
      expect(db.seller.update).not.toHaveBeenCalled();
    });

    it('saves the profile and the GST registration together', async () => {
      const db = makeDb();
      const gstin = gstinFor('08', PAN);

      const saved = await kycService(db).saveProfile(
        ctx,
        profileDto({ gstin }),
      );

      expect(db.$transaction).toHaveBeenCalledTimes(1);
      expect(db.sellerGstRegistration.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          sellerId: SELLER_ID,
          type: GstRegistrationType.REGULAR,
          gstin,
          stateCode: '08',
        }),
      });
      expect(saved.gstin).toBe(gstin);
    });

    it('does not add a GSTIN the seller already has', async () => {
      const db = makeDb();
      const gstin = gstinFor('08', PAN);
      db.sellerGstRegistration.findFirst.mockResolvedValue({ id: uid(40) });

      const saved = await kycService(db).saveProfile(
        ctx,
        profileDto({ gstin }),
      );

      expect(db.sellerGstRegistration.create).not.toHaveBeenCalled();
      expect(saved.gstin).toBe(gstin);
    });
  });

  describe('GET /seller/taxonomy/categories', () => {
    it.each([uid(3), 'root'])('accepts parentId=%s', async (parentId) => {
      const dto = plainToInstance(CategoryQueryDto, { parentId });
      expect(await validate(dto)).toHaveLength(0);
    });
  });
});
