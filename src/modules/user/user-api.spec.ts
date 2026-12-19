/// <reference types="jest" />

import { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import {
  AddressLabel,
  OtpChannel,
  OtpPurpose,
  Prisma,
  UserGender,
  UserStatus,
} from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { basename } from 'node:path';
import { Readable } from 'node:stream';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import { AppError } from '@/common/messages/app-error';
import {
  ProfilePhotoStorageService,
  photoTimestamp,
} from '@/common/storage/profile-photo-storage.service';
import type { R2Object } from '@/common/storage/r2-storage.service';
import { UserAuthController } from './auth/auth.controller';
import {
  EmailOtpSentResource,
  OtpLoginResource,
  OtpSentResource,
} from './auth/auth.resource';
import { UserAuthService, hashToken } from './auth/auth.service';
import { UserContactService } from './auth/contact.service';
import { SendOtpDto } from './auth/dto/send-otp.dto';
import { VerifyOtpDto } from './auth/dto/verify-otp.dto';
import { OtpSender } from './auth/otp-sender.service';
import { UserOtpService } from './auth/otp.service';
import { UserSessionService } from './auth/user-session.service';
import { UserProfileService } from './profile/profile.service';
import { UserAddressService } from './address/address.service';
import { AddressResource } from './address/address.resource';
import { CustomerProfileResource } from './profile/profile.resource';
import { CustomerResource } from './customer.resource';
import { isCardExpired } from './payments/card-expiry';
import { MAX_SAVED_CARDS, UserCardService } from './payments/card.service';
import {
  CreateCardDto,
  CreateUpiDto,
  UpdateUpiDto,
} from './payments/dto/payment-method.dto';
import {
  SavedCardResource,
  UpiIdResource,
} from './payments/payment-method.resource';
import { UserUpiService } from './payments/upi.service';
import { parseDateOfBirth, parseGenderInput } from './customer.mapper';

// @nestjs/jwt v12 ships ES modules only, which ts-jest (CommonJS) cannot load. Unit tests need
// sign → token, decode → claims, and a verify that fails like jsonwebtoken does (same error
// names) on a malformed token, a wrong audience or an expired token, so a stand-in is enough.
jest.mock('@nestjs/jwt', () => ({
  JwtService: class {
    sign(
      payload: object,
      options: { audience?: string; expiresIn?: number } = {},
    ) {
      const exp =
        Math.floor(Date.now() / 1000) + (options.expiresIn ?? 365 * 86400);
      const aud = options.audience ?? 'ad2ship-customer';
      const body = Buffer.from(
        JSON.stringify({ ...payload, aud, exp }),
      ).toString('base64url');
      return `test.${body}.sig`;
    }
    decode(token: string) {
      return JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString(),
      );
    }
    verify(token: string, options: { audience?: string } = {}) {
      const fail = (name: string, message: string) =>
        Object.assign(new Error(message), { name });
      let claims;
      try {
        claims = this.decode(token);
      } catch {
        throw fail('JsonWebTokenError', 'jwt malformed');
      }
      if (options.audience && claims.aud !== options.audience)
        throw fail('JsonWebTokenError', 'jwt audience invalid');
      if (claims.exp <= Date.now() / 1000)
        throw fail('TokenExpiredError', 'jwt expired');
      return claims;
    }
  },
}));

// @nestjs/passport is ES modules only too. Controller tests call the handlers directly, so the
// route guard never runs and AuthGuard can be an empty base class.
jest.mock('@nestjs/passport', () => ({
  AuthGuard: () => class {},
}));

const SECRET = 'test-secret-for-unit-tests-only';
const config = (env: Record<string, string> = {}) =>
  ({
    get: (k: string) => env[k],
    getOrThrow: (k: string) => {
      if (k === 'JWT_SECRET') return SECRET;
      throw new Error(`missing ${k}`);
    },
  }) as unknown as ConfigService;

/** Fixed UUIDs for fixtures: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const userRow = (over: Record<string, unknown> = {}) => ({
  id: uid(7),
  phone: '9876543210',
  email: null,
  name: null,
  gender: null,
  alternatePhone: null,
  dateOfBirth: null,
  status: UserStatus.ACTIVE,
  phoneVerifiedAt: new Date('2026-11-01T00:00:00Z'),
  emailVerifiedAt: null,
  lastLoginAt: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  deletedAt: null,
  ...over,
});

const addressRow = (over: Record<string, unknown> = {}) => ({
  id: uid(1),
  userId: uid(7),
  label: AddressLabel.HOME,
  name: 'Asha',
  phone: '9876543210',
  addressLine1: '12 MG Road',
  addressLine2: null,
  landmark: null,
  city: 'Jaipur',
  state: 'Rajasthan',
  stateCode: '08',
  pincode: '302001',
  country: 'IN',
  latitude: null,
  longitude: null,
  isDefault: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  ...over,
});

function mockPrisma() {
  const prisma: Record<string, any> = {
    otp: {
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    userAddress: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    userSavedCard: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    userUpiId: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
    },
    productView: { deleteMany: jest.fn() },
  };
  prisma.$transaction = jest.fn((arg: unknown) =>
    typeof arg === 'function' ? arg(prisma) : Promise.all(arg as unknown[]),
  );
  return prisma;
}

/** A loosely typed fake: a table row, a where clause or a Prisma client. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fake = Record<string, any>;

/** An in-memory otps table, for flows that send a code and check it in a later request. */
function useOtpTable(prisma: Fake) {
  const rows: Fake[] = [];
  const matches = (row: Fake, where: Fake) =>
    Object.entries(where).every(([key, value]) =>
      key === 'createdAt' ? row.createdAt > value.gt : row[key] === value,
    );
  const pick = (where: Fake) => rows.filter((row) => matches(row, where));
  prisma.otp = {
    count: jest.fn(async ({ where }) => pick(where).length),
    updateMany: jest.fn(async ({ where, data }) => {
      const hit = pick(where);
      hit.forEach((row) => Object.assign(row, data));
      return { count: hit.length };
    }),
    create: jest.fn(async ({ data }) => {
      const row = {
        id: uid(100 + rows.length),
        attempts: 0,
        consumedAt: null,
        createdAt: new Date(),
        ...data,
      };
      rows.push(row);
      return row;
    }),
    findFirst: jest.fn(async ({ where }) => pick(where).at(-1) ?? null),
    update: jest.fn(async ({ where, data }) => {
      const row = rows.find((r) => r.id === where.id)!;
      row.attempts += data.attempts?.increment ?? 0;
      return row;
    }),
  };
  return rows;
}

/** One users row that the services read and update, so multi-step flows see their own changes. */
function useUserRow(prisma: Fake, over: Record<string, unknown> = {}) {
  const row: Fake = {
    ...userRow({ photoKey: null, ...over }),
    _count: { addresses: 0 },
  };
  type Change = { where: Record<string, unknown>; data: object };
  prisma.user.findFirst.mockImplementation(async () => row);
  prisma.user.update.mockImplementation(async ({ data }: Change) =>
    Object.assign(row, data),
  );
  prisma.user.updateMany.mockImplementation(async ({ where, data }: Change) => {
    const hit = Object.entries(where).every(
      ([key, value]) => row[key] === value,
    );
    if (hit) Object.assign(row, data);
    return { count: hit ? 1 : 0 };
  });
  return row;
}

/** Profile photos go to an in-memory stand-in for the Cloudflare R2 bucket. */
class FakeR2 {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async put(key: string, body: Buffer, contentType: string) {
    this.objects.set(key, { body, contentType });
  }

  async get(key: string): Promise<R2Object | null> {
    const object = this.objects.get(key);
    return object
      ? {
          stream: Readable.from([object.body]),
          contentType: object.contentType,
        }
      : null;
  }

  async delete(key: string) {
    this.objects.delete(key);
  }
}
const r2 = new FakeR2();
const photoStorage = () => new ProfilePhotoStorageService(r2 as never);

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const upload = (buffer: Buffer) => ({ buffer, size: buffer.length });

describe('Customer app (/user)', () => {
  let prisma: ReturnType<typeof mockPrisma>;
  let jwt: JwtService;

  beforeEach(() => {
    prisma = mockPrisma();
    const { JwtService: FakeJwt } = jest.requireMock('@nestjs/jwt');
    jwt = new FakeJwt() as JwtService;
  });

  describe('OTP login', () => {
    const service = (env: Record<string, string> = {}) => {
      const cfg = config({ NODE_ENV: 'development', ...env });
      const otp = new UserOtpService(prisma as never, new OtpSender(cfg), cfg);
      return new UserAuthService(prisma as never, jwt, otp);
    };

    it('sends a dev OTP, stores only its hash, and flags a new user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const res = await service().sendOtp({ phone: '9876543210' });

      expect(res.data).toMatchObject({
        phone: '9876543210',
        isNewUser: true,
        otp: '123456',
      });
      const stored = prisma.otp.create.mock.calls[0][0].data;
      expect(stored.codeHash).not.toContain('123456');
      expect(stored.destination).toBe('9876543210');
    });

    it('adds the country code to a sent OTP in OtpSentResource', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const res = await service().sendOtp({ phone: '9876543210' });

      expect(res.data).not.toHaveProperty('countryCode');
      expect(res.data).not.toHaveProperty('fullPhone');
      expect(OtpSentResource.transform(res.data)).toMatchObject({
        countryCode: '+91',
        phone: '9876543210',
        fullPhone: '+919876543210',
        isNewUser: true,
        expiresInSeconds: 600,
      });
    });

    it('never returns the code and refuses to pretend it was sent in production', async () => {
      await expect(
        service({ NODE_ENV: 'production' }).sendOtp({ phone: '9876543210' }),
      ).rejects.toMatchObject({ code: 'OTP_DELIVERY_UNAVAILABLE' });
    });

    it('uses the fixed dev code only when development is set explicitly', () => {
      const devMode = (env: Record<string, string>) =>
        new OtpSender(config(env)).devMode;
      expect(devMode({ NODE_ENV: 'development' })).toBe(true);
      expect(devMode({ NODE_ENV: 'production' })).toBe(false);
      expect(devMode({ NODE_ENV: 'staging' })).toBe(false);
      expect(devMode({ NODE_ENV: '' })).toBe(false);
    });

    it('rate-limits OTP requests per phone', async () => {
      prisma.otp.count.mockResolvedValue(5);
      await expect(
        service().sendOtp({ phone: '9876543210' }),
      ).rejects.toMatchObject({ code: 'OTP_SEND_LIMIT' });
    });

    it('registers a new customer and opens a session on a correct OTP', async () => {
      const svc = service();
      await svc.sendOtp({ phone: '9876543210' });
      const { codeHash } = prisma.otp.create.mock.calls[0][0].data;
      prisma.otp.findFirst.mockResolvedValue({
        id: uid(1),
        codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 60_000),
      });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(userRow());

      const res = await svc.verifyOtp(
        { phone: '9876543210', otp: '123456' },
        { ip: '127.0.0.1' },
      );

      expect(res.data.isNewUser).toBe(true);
      expect(res.data.user.id).toBe(uid(7));
      const session = prisma.refreshToken.create.mock.calls[0][0].data;
      expect(session.userId).toBe(uid(7));
      expect(session.tokenHash).toBe(hashToken(res.data.token));

      const body = OtpLoginResource.transform(res.data);
      expect(body).toMatchObject({
        countryCode: '+91',
        isNewUser: true,
        token: res.data.token,
        user: { id: uid(7), countryCode: '+91' },
      });
    });

    it('logs in an existing customer and re-opens a deleted account', async () => {
      const svc = service();
      await svc.sendOtp({ phone: '9876543210' });
      const { codeHash } = prisma.otp.create.mock.calls[0][0].data;
      prisma.otp.findFirst.mockResolvedValue({
        id: uid(1),
        codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 60_000),
      });
      prisma.user.findUnique.mockResolvedValue(
        userRow({ deletedAt: new Date() }),
      );
      prisma.user.update.mockResolvedValue(userRow());

      const res = await svc.verifyOtp(
        { phone: '9876543210', otp: '123456' },
        {},
      );
      expect(res.data.isNewUser).toBe(false);
      expect(prisma.user.update.mock.calls[0][0].data.deletedAt).toBeNull();
    });

    it('rejects a wrong OTP and counts the attempt (no master code)', async () => {
      prisma.otp.findFirst.mockResolvedValue({
        id: uid(1),
        codeHash: 'ab'.repeat(32),
        attempts: 0,
        expiresAt: new Date(Date.now() + 60_000),
      });
      await expect(
        service().verifyOtp({ phone: '9876543210', otp: '123456' }, {}),
      ).rejects.toMatchObject({ code: 'OTP_INVALID' });
      expect(prisma.otp.update).toHaveBeenCalledWith({
        where: { id: uid(1) },
        data: { attempts: { increment: 1 } },
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('blocks after too many wrong attempts', async () => {
      prisma.otp.findFirst.mockResolvedValue({
        id: uid(1),
        codeHash: 'ab'.repeat(32),
        attempts: 5,
        expiresAt: new Date(Date.now() + 60_000),
      });
      await expect(
        service().verifyOtp({ phone: '9876543210', otp: '111111' }, {}),
      ).rejects.toMatchObject({ code: 'OTP_ATTEMPTS_EXCEEDED' });
    });
  });

  describe('Profile', () => {
    const service = () =>
      new UserProfileService(prisma as never, photoStorage());

    it('returns the profile with the saved-address count and legacy gender code', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...userRow({
          gender: UserGender.FEMALE,
          dateOfBirth: new Date(Date.UTC(1998, 4, 15)),
        }),
        _count: { addresses: 2 },
      });
      const res = CustomerProfileResource.transform(
        await service().getProfile(uid(7)),
      );
      expect(res).toMatchObject({
        id: uid(7),
        gender: 2,
        genderKey: 'FEMALE',
        dateOfBirth: '15-05-1998',
        savedAddressesCount: 2,
      });
    });

    it('rejects an email used by another customer', async () => {
      prisma.user.findFirst.mockResolvedValue({ id: uid(9) });
      await expect(
        service().updateProfile(uid(7), { email: 'taken@example.com' }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_EMAIL_IN_USE' });
    });

    it('rejects an impossible date of birth', async () => {
      await expect(
        service().updateProfile(uid(7), { dateOfBirth: '31-02-1998' }),
      ).rejects.toMatchObject({ code: 'DATE_OF_BIRTH_INVALID' });
    });

    it('closes the account, its addresses, its saved payment methods and every session', async () => {
      prisma.user.update.mockResolvedValue(userRow());
      await service().deleteAccount(uid(7), {});
      expect(prisma.user.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(
        Date,
      );
      expect(prisma.userAddress.updateMany).toHaveBeenCalled();
      expect(prisma.userSavedCard.deleteMany).toHaveBeenCalledWith({
        where: { userId: uid(7) },
      });
      expect(prisma.productView.deleteMany).toHaveBeenCalledWith({
        where: { userId: uid(7) },
      });
      expect(prisma.userUpiId.deleteMany).not.toHaveBeenCalled();
      const upiClose = prisma.userUpiId.updateMany.mock.calls[0][0];
      expect(upiClose.where).toEqual({ userId: uid(7), deletedAt: null });
      expect(upiClose.data.deletedAt).toBeInstanceOf(Date);
      expect(upiClose.data.isDefault).toBe(false);
      expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
        userId: uid(7),
        revokedAt: null,
      });
    });
  });

  describe('Profile photo', () => {
    const service = () =>
      new UserProfileService(prisma as never, photoStorage());

    it('stores a new photo, points photoUrl at it and deletes the old file', async () => {
      const user = useUserRow(prisma);
      const svc = service();

      await svc.updatePhoto(uid(7), upload(PNG));
      const firstKey = user.photoKey;
      expect(firstKey).toMatch(
        new RegExp(
          `^users/photo/${uid(7)}_\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2}-\\d{3}\\.png$`,
        ),
      );
      expect(r2.objects.get(firstKey)?.contentType).toBe('image/png');

      const res = CustomerProfileResource.transform(
        await svc.updatePhoto(uid(7), upload(JPEG)),
      );
      expect(user.photoKey).toMatch(/\.jpg$/);
      expect(r2.objects.get(user.photoKey)?.contentType).toBe('image/jpeg');
      expect(r2.objects.has(firstKey)).toBe(false);
      // `v` is the date and time only: the URL does not repeat the user ID.
      const dateTime = basename(user.photoKey, '.jpg').slice(
        `${uid(7)}_`.length,
      );
      expect(res.photoUrl).toBe(`/user/profile/me/photo?v=${dateTime}`);
    });

    it('names the photo after the user and the Indian date and time', async () => {
      // 11:05:12.123 UTC is 16:35:12.123 in India.
      expect(photoTimestamp(new Date('2026-12-10T11:05:12.123Z'))).toBe(
        '2026-12-10_16-35-12-123',
      );
      // 19:00 UTC on 31 Dec is already New Year in India.
      expect(photoTimestamp(new Date('2026-12-31T19:00:00.000Z'))).toBe(
        '2027-01-01_00-30-00-000',
      );
      const key = await photoStorage().save(
        uid(7),
        upload(PNG),
        new Date('2026-12-10T11:05:12.123Z'),
      );
      expect(key).toBe(`users/photo/${uid(7)}_2026-12-10_16-35-12-123.png`);
    });

    it('keeps the photo when the new upload got the same name as the old one', async () => {
      const user = useUserRow(prisma);
      const photos = photoStorage();
      const sameName = `users/photo/${uid(7)}_2026-12-10_16-35-12-123.png`;
      user.photoKey = sameName;
      jest.spyOn(photos, 'save').mockResolvedValue(sameName);
      const remove = jest.spyOn(photos, 'remove');
      await new UserProfileService(prisma as never, photos).updatePhoto(
        uid(7),
        upload(PNG),
      );
      expect(remove).not.toHaveBeenCalled();
    });

    it('still gives a photoUrl for photos saved with the old key format', () => {
      expect(
        CustomerResource.transform({
          ...userRow(),
          photoKey: `users/${uid(7)}/photo/0193f0c2-1111-7222-8333-944455556666.png`,
        }).photoUrl,
      ).toBe('/user/profile/me/photo?v=0193f0c2-1111-7222-8333-944455556666');
    });

    it('streams the photo back with its image type', async () => {
      useUserRow(prisma);
      const svc = service();
      await svc.updatePhoto(uid(7), upload(PNG));

      const file = await svc.getPhoto(uid(7));
      expect(file.getHeaders().type).toBe('image/png');
      const chunks: Buffer[] = [];
      for await (const chunk of file.getStream()) chunks.push(chunk as Buffer);
      expect(Buffer.concat(chunks)).toEqual(PNG);
    });

    it('accepts only JPG, PNG or WEBP images and saves nothing otherwise', async () => {
      useUserRow(prisma);
      await expect(
        service().updatePhoto(uid(7), upload(Buffer.from('%PDF-1.7 file'))),
      ).rejects.toMatchObject({ code: 'PHOTO_TYPE_NOT_ALLOWED' });
      await expect(
        service().updatePhoto(uid(7), undefined),
      ).rejects.toMatchObject({ code: 'FILE_REQUIRED' });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('has no photo until one is uploaded', async () => {
      const user = useUserRow(prisma);
      await expect(service().getPhoto(uid(7))).rejects.toMatchObject({
        code: 'PHOTO_NOT_FOUND',
      });
      expect(CustomerResource.transform(user).photoUrl).toBeNull();
    });
  });

  /** OTP methods EMAIL, MOBILE and NEW_MOBILE share one service. */
  const contactService = () => {
    const cfg = config({ NODE_ENV: 'development' });
    const otp = new UserOtpService(prisma as never, new OtpSender(cfg), cfg);
    return new UserContactService(prisma as never, otp, jwt);
  };

  describe('Email verification', () => {
    beforeEach(() => useOtpTable(prisma));

    it('sends an OTP by email to the saved address, then marks it verified', async () => {
      const user = useUserRow(prisma, { email: 'asha@example.com' });
      const svc = contactService();

      const sent = await svc.sendEmailOtp(uid(7));
      expect(sent.message).toBe('OTP sent to asha@example.com.');
      expect(EmailOtpSentResource.transform(sent.data)).toEqual({
        email: 'asha@example.com',
        expiresInSeconds: 600,
      });
      expect(prisma.otp.create.mock.calls[0][0].data).toMatchObject({
        channel: OtpChannel.EMAIL,
        destination: 'asha@example.com',
        purpose: OtpPurpose.EMAIL_VERIFY,
      });

      const verified = await svc.verifyEmail(uid(7), '123456');
      expect(verified.message).toBe('Your email address has been verified.');
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
      expect(
        CustomerProfileResource.transform(verified.data).emailVerifiedAt,
      ).toBeInstanceOf(Date);
    });

    it('rejects a wrong code and leaves the email unverified', async () => {
      const user = useUserRow(prisma, { email: 'asha@example.com' });
      const svc = contactService();
      await svc.sendEmailOtp(uid(7));

      await expect(svc.verifyEmail(uid(7), '000000')).rejects.toMatchObject({
        code: 'OTP_INVALID',
      });
      expect(user.emailVerifiedAt).toBeNull();
    });

    it('does not verify an address that was changed after the code was sent', async () => {
      const user = useUserRow(prisma, { email: 'asha@example.com' });
      const svc = contactService();
      await svc.sendEmailOtp(uid(7));
      user.email = 'other@example.com'; // PATCH profile/me in between

      await expect(svc.verifyEmail(uid(7), '123456')).rejects.toMatchObject({
        code: 'OTP_INVALID',
      });
      expect(user.emailVerifiedAt).toBeNull();
    });

    it('needs a saved email that is not verified yet', async () => {
      useUserRow(prisma, { email: null });
      await expect(contactService().sendEmailOtp(uid(7))).rejects.toMatchObject(
        { code: 'EMAIL_NOT_ADDED' },
      );
      useUserRow(prisma, {
        email: 'asha@example.com',
        emailVerifiedAt: new Date(),
      });
      await expect(contactService().sendEmailOtp(uid(7))).rejects.toMatchObject(
        { code: 'EMAIL_ALREADY_VERIFIED' },
      );
    });
  });

  describe('Change mobile number', () => {
    beforeEach(() => {
      useOtpTable(prisma);
      prisma.user.findUnique.mockResolvedValue(null); // the new number is free
    });

    /** Steps 1 and 2: verify the current number, get the change token. */
    async function verifyCurrent(svc: UserContactService) {
      await svc.sendCurrentMobileOtp(uid(7));
      const { data } = await svc.verifyCurrentMobile(uid(7), '123456');
      return data.changeToken;
    }

    it('verifies the current number, then the new one, and saves it', async () => {
      const user = useUserRow(prisma);
      const verifiedBefore = user.phoneVerifiedAt.getTime();
      const svc = contactService();

      const step1 = await svc.sendCurrentMobileOtp(uid(7));
      expect(step1.message).toBe('OTP sent to +91 9876543210.');
      expect(OtpSentResource.transform(step1.data)).toEqual({
        countryCode: '+91',
        phone: '9876543210',
        fullPhone: '+919876543210',
        expiresInSeconds: 600,
      });

      const ticket = await svc.verifyCurrentMobile(uid(7), '123456');
      expect(ticket.message).toBe(
        'Mobile number verified. Now enter your new mobile number.',
      );
      expect(ticket.data.expiresInSeconds).toBe(900);
      const { changeToken } = ticket.data;

      const step3 = await svc.sendNewMobileOtp(
        uid(7),
        '9123456789',
        changeToken,
      );
      expect(step3.message).toBe('OTP sent to +91 9123456789.');

      const changed = await svc.changeMobile(
        uid(7),
        '9123456789',
        '123456',
        changeToken,
      );
      expect(changed.message).toBe('Your mobile number has been changed.');
      expect(CustomerProfileResource.transform(changed.data).phone).toBe(
        '9123456789',
      );
      expect(user.phone).toBe('9123456789');
      expect(user.phoneVerifiedAt.getTime()).toBeGreaterThan(verifiedBefore);
      expect(
        prisma.otp.create.mock.calls.map(([{ data }]: [{ data: Fake }]) => [
          data.channel,
          data.destination,
          data.purpose,
        ]),
      ).toEqual([
        [OtpChannel.SMS, '9876543210', OtpPurpose.PHONE_VERIFY],
        [OtpChannel.SMS, '9123456789', OtpPurpose.PHONE_VERIFY],
      ]);
    });

    it('needs the change token from verifying the current number', async () => {
      useUserRow(prisma);
      const svc = contactService();
      const loginToken = jwt.sign({ sub: uid(7), phone: '9876543210' });

      for (const token of ['not-a-token', loginToken])
        await expect(
          svc.sendNewMobileOtp(uid(7), '9123456789', token),
        ).rejects.toMatchObject({ code: 'PHONE_CHANGE_EXPIRED' });
      expect(prisma.otp.create).not.toHaveBeenCalled();
    });

    it('rejects a change token issued to another customer', async () => {
      useUserRow(prisma, { id: uid(9) });
      const svc = contactService();
      await svc.sendCurrentMobileOtp(uid(9));
      const { changeToken } = (await svc.verifyCurrentMobile(uid(9), '123456'))
        .data;

      useUserRow(prisma); // customer uid(7)
      await expect(
        svc.sendNewMobileOtp(uid(7), '9123456789', changeToken),
      ).rejects.toMatchObject({ code: 'PHONE_CHANGE_EXPIRED' });
    });

    it('expires the change token after 15 minutes', async () => {
      useUserRow(prisma);
      const svc = contactService();
      const changeToken = await verifyCurrent(svc);

      const clock = jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.now() + 16 * 60_000);
      try {
        await expect(
          svc.sendNewMobileOtp(uid(7), '9123456789', changeToken),
        ).rejects.toMatchObject({ code: 'PHONE_CHANGE_EXPIRED' });
      } finally {
        clock.mockRestore();
      }
    });

    it('stops accepting the token once the number has changed', async () => {
      useUserRow(prisma);
      const svc = contactService();
      const changeToken = await verifyCurrent(svc);
      await svc.sendNewMobileOtp(uid(7), '9123456789', changeToken);
      await svc.changeMobile(uid(7), '9123456789', '123456', changeToken);

      await expect(
        svc.sendNewMobileOtp(uid(7), '9000000001', changeToken),
      ).rejects.toMatchObject({ code: 'PHONE_CHANGE_EXPIRED' });
    });

    it("does not accept the current number's code for the new number", async () => {
      const user = useUserRow(prisma);
      const svc = contactService();
      const changeToken = await verifyCurrent(svc);

      // Step 3 skipped: no code was ever sent to the new number.
      await expect(
        svc.changeMobile(uid(7), '9123456789', '123456', changeToken),
      ).rejects.toMatchObject({ code: 'OTP_INVALID' });
      expect(user.phone).toBe('9876543210');
    });

    it('refuses the current number and numbers registered to another account', async () => {
      const user = useUserRow(prisma);
      const svc = contactService();
      const changeToken = await verifyCurrent(svc);

      await expect(
        svc.sendNewMobileOtp(uid(7), '9876543210', changeToken),
      ).rejects.toMatchObject({ code: 'PHONE_UNCHANGED' });

      prisma.user.findUnique.mockResolvedValue({ id: uid(9) });
      await expect(
        svc.sendNewMobileOtp(uid(7), '9123456789', changeToken),
      ).rejects.toMatchObject({ code: 'CUSTOMER_PHONE_IN_USE' });

      // Registered by someone else between the check and the save.
      prisma.user.findUnique.mockResolvedValue(null);
      await svc.sendNewMobileOtp(uid(7), '9123456789', changeToken);
      prisma.user.updateMany.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(
        svc.changeMobile(uid(7), '9123456789', '123456', changeToken),
      ).rejects.toMatchObject({ code: 'CUSTOMER_PHONE_IN_USE' });
      expect(user.phone).toBe('9876543210');
    });
  });

  describe('One OTP API: auth/send-otp and auth/verify-otp', () => {
    const controller = () => {
      const cfg = config({ NODE_ENV: 'development' });
      const otp = new UserOtpService(prisma as never, new OtpSender(cfg), cfg);
      return new UserAuthController(
        new UserAuthService(prisma as never, jwt, otp),
        new UserContactService(prisma as never, otp, jwt),
        new UserSessionService(prisma as never, jwt),
      );
    };
    const request = (token?: string) =>
      ({
        headers: token ? { authorization: `Bearer ${token}` } : {},
        ip: '127.0.0.1',
      }) as never;
    const body = <T extends object>(cls: new () => T, plain: object) =>
      plainToInstance(cls, plain);
    const fieldsWithErrors = async (cls: new () => object, plain: object) =>
      (await validate(plainToInstance(cls, plain)))
        .map((error) => error.property)
        .sort();

    beforeEach(() => useOtpTable(prisma));

    it('checks the body per method: LOGIN by default, phone and changeToken only where needed', async () => {
      expect(body(SendOtpDto, { phone: '9876543210' }).method).toBe('LOGIN');
      expect(await fieldsWithErrors(SendOtpDto, {})).toEqual(['phone']);
      expect(await fieldsWithErrors(SendOtpDto, { method: 'email' })).toEqual(
        [],
      );
      expect(await fieldsWithErrors(SendOtpDto, { method: 'Mobile' })).toEqual(
        [],
      );
      expect(
        await fieldsWithErrors(SendOtpDto, { method: 'new_mobile' }),
      ).toEqual(['changeToken', 'phone']);
      expect(
        await fieldsWithErrors(VerifyOtpDto, {
          method: 'new-mobile',
          phone: '+91 91234 56789',
          changeToken: 'token',
          otp: 123456,
        }),
      ).toEqual([]);
      expect(await fieldsWithErrors(VerifyOtpDto, { method: 'email' })).toEqual(
        ['otp'],
      );
      expect(
        await fieldsWithErrors(SendOtpDto, {
          method: 'whatsapp',
          phone: '9876543210',
        }),
      ).toEqual(['method']);
    });

    it('sends a login OTP without a token', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const res = await controller().sendOtp(
        body(SendOtpDto, { phone: '9876543210' }),
        request(),
      );
      expect(res.data).toMatchObject({
        phone: '9876543210',
        fullPhone: '+919876543210',
        isNewUser: true,
      });
    });

    it('refuses the logged-in methods without a token, before any code is sent or checked', async () => {
      for (const method of ['email', 'mobile', 'new_mobile']) {
        const fields = {
          method,
          phone: '9123456789',
          changeToken: 'token',
          otp: '123456',
        };
        await expect(
          controller().sendOtp(body(SendOtpDto, fields), request()),
        ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
        await expect(
          controller().verifyOtp(body(VerifyOtpDto, fields), request()),
        ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
      }
      expect(prisma.otp.create).not.toHaveBeenCalled();
      expect(prisma.otp.findFirst).not.toHaveBeenCalled();
    });

    it("verifies the logged-in customer's email through the same two routes", async () => {
      const user = useUserRow(prisma, { email: 'asha@example.com' });
      const token = jwt.sign({ sub: uid(7), phone: '9876543210' });
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: uid(50),
        userId: uid(7),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user,
      });

      const sent = await controller().sendOtp(
        body(SendOtpDto, { method: 'email' }),
        request(token),
      );
      expect(sent).toMatchObject({
        message: 'OTP sent to asha@example.com.',
        data: { email: 'asha@example.com', expiresInSeconds: 600 },
      });
      const verified = await controller().verifyOtp(
        body(VerifyOtpDto, { method: 'email', otp: '123456' }),
        request(token),
      );
      expect(verified.message).toBe('Your email address has been verified.');
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    });
  });

  describe('Sessions (the guard and the OTP API share these checks)', () => {
    const sessions = () => new UserSessionService(prisma as never, jwt);
    const request = (token?: string) =>
      ({
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }) as never;
    const session = (over: Fake = {}) => ({
      id: uid(50),
      userId: uid(7),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: userRow(),
      ...over,
    });

    it('accepts a live login and names the customer and the session', async () => {
      const token = jwt.sign({ sub: uid(7), phone: '9876543210' });
      prisma.refreshToken.findUnique.mockResolvedValue(session());

      await expect(sessions().authenticate(request(token))).resolves.toEqual({
        id: uid(7),
        phone: '9876543210',
        name: null,
        email: null,
        sessionId: uid(50),
      });
      expect(prisma.refreshToken.findUnique.mock.calls[0][0].where).toEqual({
        tokenHash: hashToken(token),
      });
    });

    it('rejects a missing, malformed, foreign, logged-out or expired token', async () => {
      const token = jwt.sign({ sub: uid(7) });
      await expect(sessions().authenticate(request())).rejects.toMatchObject({
        code: 'AUTH_REQUIRED',
      });
      await expect(
        sessions().authenticate(request('not-a-token')),
      ).rejects.toMatchObject({ code: 'SESSION_INVALID' });
      await expect(
        sessions().authenticate(
          request(jwt.sign({ sub: uid(7) }, { audience: 'another-app' })),
        ),
      ).rejects.toMatchObject({ code: 'SESSION_INVALID' });

      prisma.refreshToken.findUnique.mockResolvedValue(
        session({ revokedAt: new Date() }),
      );
      await expect(
        sessions().authenticate(request(token)),
      ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });

      const clock = jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.now() + 366 * 86_400_000);
      try {
        await expect(
          sessions().authenticate(request(token)),
        ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
      } finally {
        clock.mockRestore();
      }
    });
  });

  describe('Addresses', () => {
    const service = () => new UserAddressService(prisma as never);
    const dto = {
      name: 'Asha',
      phone: '9876543210',
      pincode: '302001',
      addressLine1: '12 MG Road',
      city: 'Jaipur',
      state: 'Rajasthan',
    };

    it('makes the first address the default and fills the GST state code', async () => {
      prisma.userAddress.count.mockResolvedValue(0);
      prisma.userAddress.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          addressRow({ ...data, id: uid(1) }),
      );
      const res = await service().create(uid(7), dto);
      const data = prisma.userAddress.create.mock.calls[0][0].data;
      expect(data.isDefault).toBe(true);
      expect(data.stateCode).toBe('08');
      expect(AddressResource.transform(res).addressType).toBe('HOME');
    });

    it('clears the old default before setting a new one', async () => {
      prisma.userAddress.findFirst.mockResolvedValue(
        addressRow({ id: uid(2) }),
      );
      prisma.userAddress.update.mockResolvedValue(
        addressRow({ id: uid(2), isDefault: true }),
      );
      await service().setDefault(uid(7), uid(2));
      const clearOrder =
        prisma.userAddress.updateMany.mock.invocationCallOrder[0];
      const setOrder = prisma.userAddress.update.mock.invocationCallOrder[0];
      expect(clearOrder).toBeLessThan(setOrder);
    });

    it('promotes the newest remaining address when the default is deleted', async () => {
      prisma.userAddress.findFirst
        .mockResolvedValueOnce(addressRow({ id: uid(1), isDefault: true }))
        .mockResolvedValueOnce(addressRow({ id: uid(3) }));
      await service().remove(uid(7), uid(1));
      expect(prisma.userAddress.update).toHaveBeenLastCalledWith({
        where: { id: uid(3) },
        data: { isDefault: true },
      });
    });

    it("does not touch another customer's address", async () => {
      prisma.userAddress.findFirst.mockResolvedValue(null);
      await expect(service().remove(uid(7), uid(99))).rejects.toBeInstanceOf(
        AppError,
      );
    });
  });

  describe('Payments: saved cards', () => {
    const service = () => new UserCardService(prisma as never);
    const nextYear = new Date().getUTCFullYear() + 1;
    const dto = (over: Partial<CreateCardDto> = {}) =>
      ({
        gateway: 'RAZORPAY',
        gatewayToken: 'token_ABC123',
        network: 'VISA',
        last4: '4242',
        expiryMonth: 8,
        expiryYear: nextYear,
        ...over,
      }) as CreateCardDto;
    const cardRow = (over: Record<string, unknown> = {}) => ({
      id: uid(1),
      userId: uid(7),
      gateway: 'RAZORPAY',
      gatewayToken: 'token_ABC123',
      network: 'VISA',
      cardType: null,
      issuer: null,
      last4: '4242',
      expiryMonth: 8,
      expiryYear: 2029,
      cardholderName: null,
      nickname: null,
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...over,
    });
    const fieldsWithErrors = async (plain: object) =>
      (await validate(plainToInstance(CreateCardDto, plain)))
        .map((error) => error.property)
        .sort();

    it('refuses the CVV and the full card number instead of quietly dropping them', async () => {
      const valid = { ...dto(), expiryYear: '29', network: 'American Express' };
      expect(await fieldsWithErrors(valid)).toEqual([]);
      expect(await fieldsWithErrors({ ...valid, cvv: '123' })).toEqual(['cvv']);
      expect(
        await fieldsWithErrors({ ...valid, cardNumber: '4111111111111111' }),
      ).toEqual(['cardNumber']);
      expect(await fieldsWithErrors({ ...valid, last4: '42424' })).toEqual([
        'last4',
      ]);

      const parsed = plainToInstance(CreateCardDto, valid);
      expect(parsed.network).toBe('AMEX');
      expect(parsed.expiryYear).toBe(2029);
    });

    it('makes the first card the default and never sends the token back', async () => {
      prisma.userSavedCard.findFirst.mockResolvedValue(null);
      prisma.userSavedCard.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          cardRow({ ...data, id: uid(1) }),
      );
      const row = await service().create(uid(7), dto());
      const data = prisma.userSavedCard.create.mock.calls[0][0].data;
      expect(data.isDefault).toBe(true);
      expect(data).not.toHaveProperty('cvv');
      expect(data).not.toHaveProperty('cardNumber');

      const res = SavedCardResource.transform(row);
      expect(res).toMatchObject({
        last4: '4242',
        maskedNumber: '•••• 4242',
        expiry: `08/${String(nextYear % 100).padStart(2, '0')}`,
        isExpired: false,
        isDefault: true,
      });
      expect(res).not.toHaveProperty('gatewayToken');
    });

    it('refuses an expired card, a card saved twice and more than the limit', async () => {
      await expect(
        service().create(uid(7), dto({ expiryYear: 2020 })),
      ).rejects.toMatchObject({ code: 'CARD_EXPIRED' });

      prisma.userSavedCard.findFirst.mockResolvedValueOnce({ id: uid(1) });
      await expect(service().create(uid(7), dto())).rejects.toMatchObject({
        code: 'CARD_ALREADY_SAVED',
      });

      prisma.userSavedCard.findFirst.mockResolvedValueOnce(null);
      prisma.userSavedCard.count.mockResolvedValueOnce(MAX_SAVED_CARDS);
      await expect(service().create(uid(7), dto())).rejects.toMatchObject({
        code: 'CARD_LIMIT_REACHED',
      });
      expect(prisma.userSavedCard.create).not.toHaveBeenCalled();
    });

    it('treats a card as valid until the end of its expiry month', () => {
      expect(isCardExpired(8, 2029, new Date('2029-08-31T23:59:59Z'))).toBe(
        false,
      );
      expect(isCardExpired(8, 2029, new Date('2029-09-01T00:00:00Z'))).toBe(
        true,
      );
      expect(isCardExpired(12, 2029, new Date('2029-12-15T00:00:00Z'))).toBe(
        false,
      );
    });

    it('promotes the newest remaining card when the default is removed', async () => {
      prisma.userSavedCard.findFirst
        .mockResolvedValueOnce(cardRow({ id: uid(1), isDefault: true }))
        .mockResolvedValueOnce(cardRow({ id: uid(3) }));
      await service().remove(uid(7), uid(1));
      expect(prisma.userSavedCard.delete).toHaveBeenCalledWith({
        where: { id: uid(1) },
      });
      expect(prisma.userSavedCard.update).toHaveBeenLastCalledWith({
        where: { id: uid(3) },
        data: { isDefault: true },
      });
    });

    it("does not touch another customer's card", async () => {
      prisma.userSavedCard.findFirst.mockResolvedValue(null);
      await expect(service().remove(uid(7), uid(99))).rejects.toMatchObject({
        code: 'CARD_NOT_FOUND',
      });
      expect(prisma.userSavedCard.findFirst.mock.calls[0][0].where).toEqual({
        id: uid(99),
        userId: uid(7),
      });
      expect(prisma.userSavedCard.delete).not.toHaveBeenCalled();
    });
  });

  describe('Payments: UPI IDs (stored encrypted)', () => {
    // Real AES-256-GCM / HMAC with a throw-away key, so encrypt → decrypt is really exercised.
    const encryption = new FieldEncryptionService({
      getOrThrow: () => Buffer.alloc(32, 7).toString('base64'),
    } as never);
    const service = () => new UserUpiService(prisma as never, encryption);
    const upiRow = (
      over: Record<string, unknown> = {},
      vpa = 'asha@okhdfcbank',
    ) => ({
      id: uid(1),
      userId: uid(7),
      vpaEncrypted: encryption.encrypt(vpa),
      vpaHash: encryption.blindIndex(vpa),
      nickname: null,
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...over,
    });
    const upiIdErrors = async (upiId: unknown) =>
      (await validate(plainToInstance(CreateUpiDto, { upiId }))).length;

    it('accepts name@bank in any case and lower-cases it', async () => {
      expect(
        plainToInstance(CreateUpiDto, { upiId: ' Asha.Rao@OkHdfcBank ' }).upiId,
      ).toBe('asha.rao@okhdfcbank');
      expect(await upiIdErrors('asha.rao@okhdfcbank')).toBe(0);
      expect(await upiIdErrors('9876543210@kotak811')).toBe(0);
      for (const bad of [
        'asha',
        'asha@',
        '@ybl',
        'asha@@ybl',
        'asha@1bank',
        '',
      ])
        expect(await upiIdErrors(bad)).toBeGreaterThan(0);
    });

    it('saves the UPI ID encrypted, makes the first one the default and gives it back decrypted', async () => {
      prisma.userUpiId.findFirst.mockResolvedValue(null);
      prisma.userUpiId.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) => ({
          ...upiRow(),
          ...data,
        }),
      );
      const view = await service().create(uid(7), {
        upiId: 'asha@okhdfcbank',
      });

      const data = prisma.userUpiId.create.mock.calls[0][0].data;
      expect(data).not.toHaveProperty('vpa');
      expect(data.vpaEncrypted).toMatch(/^v1:/);
      expect(data.vpaEncrypted).not.toContain('asha');
      expect(encryption.decrypt(data.vpaEncrypted)).toBe('asha@okhdfcbank');
      expect(data.vpaHash).toBe(encryption.blindIndex('asha@okhdfcbank'));
      expect(data.isDefault).toBe(true);

      const res = UpiIdResource.transform(view);
      expect(res).toMatchObject({ upiId: 'asha@okhdfcbank', isDefault: true });
      expect(res).not.toHaveProperty('vpaEncrypted');
      expect(res).not.toHaveProperty('vpaHash');
    });

    it('decrypts every UPI ID in the list', async () => {
      prisma.userUpiId.findMany.mockResolvedValue([
        upiRow({ id: uid(1), isDefault: true }, 'asha@okhdfcbank'),
        upiRow({ id: uid(2) }, '9876543210@ybl'),
      ]);
      const res = UpiIdResource.collection(await service().list(uid(7)));
      expect(res.map((r) => r.upiId)).toEqual([
        'asha@okhdfcbank',
        '9876543210@ybl',
      ]);
    });

    it('finds a UPI ID saved twice by its hash, on add and on edit', async () => {
      // Same UPI ID → different ciphertext every time, same hash.
      expect(encryption.encrypt('asha@okhdfcbank')).not.toBe(
        encryption.encrypt('asha@okhdfcbank'),
      );

      prisma.userUpiId.findFirst.mockResolvedValueOnce({ id: uid(2) });
      await expect(
        service().create(uid(7), { upiId: 'asha@okhdfcbank' }),
      ).rejects.toMatchObject({ code: 'UPI_ALREADY_SAVED' });
      expect(prisma.userUpiId.findFirst.mock.calls[0][0].where).toEqual({
        userId: uid(7),
        vpaHash: encryption.blindIndex('asha@okhdfcbank'),
        deletedAt: null,
      });

      prisma.userUpiId.findFirst
        .mockResolvedValueOnce(upiRow({ id: uid(1) }, 'asha@ybl'))
        .mockResolvedValueOnce({ id: uid(2) });
      await expect(
        service().update(uid(7), uid(1), {
          upiId: 'asha@okhdfcbank',
        } as UpdateUpiDto),
      ).rejects.toMatchObject({ code: 'UPI_ALREADY_SAVED' });
      expect(prisma.userUpiId.update).not.toHaveBeenCalled();
    });

    it('renames a UPI ID without checking it against itself or re-encrypting it', async () => {
      prisma.userUpiId.findFirst.mockResolvedValueOnce(upiRow());
      prisma.userUpiId.update.mockResolvedValue(upiRow({ nickname: 'Main' }));
      await service().update(uid(7), uid(1), {
        upiId: 'asha@okhdfcbank',
        nickname: 'Main',
      });
      expect(prisma.userUpiId.findFirst).toHaveBeenCalledTimes(1);
      expect(prisma.userUpiId.update.mock.calls[0][0].data).toEqual({
        nickname: 'Main',
      });
    });

    it('re-encrypts a changed UPI ID', async () => {
      prisma.userUpiId.findFirst
        .mockResolvedValueOnce(upiRow({}, 'asha@ybl'))
        .mockResolvedValueOnce(null);
      prisma.userUpiId.update.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) => ({
          ...upiRow({}, 'asha@ybl'),
          ...data,
        }),
      );
      const view = await service().update(uid(7), uid(1), {
        upiId: 'asha@okhdfcbank',
      });
      const data = prisma.userUpiId.update.mock.calls[0][0].data;
      expect(encryption.decrypt(data.vpaEncrypted)).toBe('asha@okhdfcbank');
      expect(data.vpaHash).toBe(encryption.blindIndex('asha@okhdfcbank'));
      expect(view.upiId).toBe('asha@okhdfcbank');
    });

    it('clears the old default before setting a new one', async () => {
      prisma.userUpiId.findFirst.mockResolvedValue(upiRow({ id: uid(2) }));
      prisma.userUpiId.update.mockResolvedValue(
        upiRow({ id: uid(2), isDefault: true }),
      );
      await service().setDefault(uid(7), uid(2));
      const clearOrder =
        prisma.userUpiId.updateMany.mock.invocationCallOrder[0];
      const setOrder = prisma.userUpiId.update.mock.invocationCallOrder[0];
      expect(clearOrder).toBeLessThan(setOrder);
    });

    it('soft-deletes a UPI ID and promotes the newest remaining one when it was the default', async () => {
      prisma.userUpiId.findFirst
        .mockResolvedValueOnce(upiRow({ id: uid(1), isDefault: true }))
        .mockResolvedValueOnce(upiRow({ id: uid(3) }));
      await service().remove(uid(7), uid(1));

      expect(prisma.userUpiId.delete).not.toHaveBeenCalled();
      const removed = prisma.userUpiId.update.mock.calls[0][0];
      expect(removed.where).toEqual({ id: uid(1) });
      expect(removed.data.deletedAt).toBeInstanceOf(Date);
      expect(removed.data.isDefault).toBe(false);

      expect(prisma.userUpiId.findFirst.mock.calls[1][0].where).toEqual({
        userId: uid(7),
        deletedAt: null,
      });
      expect(prisma.userUpiId.update).toHaveBeenLastCalledWith({
        where: { id: uid(3) },
        data: { isDefault: true },
      });
    });

    it('hides removed UPI IDs and does not count them towards the limit', async () => {
      prisma.userUpiId.findMany.mockResolvedValue([]);
      await service().list(uid(7));
      expect(prisma.userUpiId.findMany.mock.calls[0][0].where).toEqual({
        userId: uid(7),
        deletedAt: null,
      });

      prisma.userUpiId.findFirst.mockResolvedValue(null);
      prisma.userUpiId.create.mockResolvedValue(upiRow());
      await service().create(uid(7), { upiId: 'asha@okhdfcbank' });
      expect(prisma.userUpiId.count.mock.calls[0][0].where).toEqual({
        userId: uid(7),
        deletedAt: null,
      });
    });

    it("does not touch another customer's or an already removed UPI ID", async () => {
      prisma.userUpiId.findFirst.mockResolvedValue(null);
      await expect(service().remove(uid(7), uid(99))).rejects.toMatchObject({
        code: 'UPI_NOT_FOUND',
      });
      expect(prisma.userUpiId.findFirst.mock.calls[0][0].where).toEqual({
        id: uid(99),
        userId: uid(7),
        deletedAt: null,
      });
      expect(prisma.userUpiId.update).not.toHaveBeenCalled();
    });
  });

  describe('input parsing', () => {
    it.each([
      [1, UserGender.MALE],
      ['female', UserGender.FEMALE],
      ['O', UserGender.OTHER],
      ['', null],
    ])('gender %p → %p', (input, expected) => {
      expect(parseGenderInput({ value: input })).toBe(expected);
    });

    it('accepts DD-MM-YYYY and day / month / year', () => {
      expect(parseDateOfBirth({ dateOfBirth: '15-05-1998' })).toEqual(
        new Date(Date.UTC(1998, 4, 15)),
      );
      expect(parseDateOfBirth({ date: 15, month: 5, year: 1998 })).toEqual(
        new Date(Date.UTC(1998, 4, 15)),
      );
      expect(parseDateOfBirth({ dateOfBirth: '' })).toBeNull();
      expect(parseDateOfBirth({ dateOfBirth: '2999-01-01' })).toBe('invalid');
    });
  });
});
