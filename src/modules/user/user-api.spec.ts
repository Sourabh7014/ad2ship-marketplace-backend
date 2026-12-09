/// <reference types="jest" />

import { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { AddressLabel, UserGender, UserStatus } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { UserAuthService, hashToken } from './auth/auth.service';
import { OtpSender } from './auth/otp-sender.service';
import { UserProfileService } from './profile/profile.service';
import { UserAddressService } from './address/address.service';
import { AddressResource } from './address/address.resource';
import { CustomerProfileResource } from './profile/profile.resource';
import { parseDateOfBirth, parseGenderInput } from './customer.mapper';

// @nestjs/jwt v12 ships ES modules only, which ts-jest (CommonJS) cannot load. Unit tests only
// need sign → token and decode → { exp }, so a stand-in is enough.
jest.mock('@nestjs/jwt', () => ({
  JwtService: class {
    sign(payload: object) {
      const exp = Math.floor(Date.now() / 1000) + 365 * 86400;
      const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString(
        'base64url',
      );
      return `test.${body}.sig`;
    }
    decode(token: string) {
      return JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString(),
      );
    }
  },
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
    },
    userAddress: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    refreshToken: { create: jest.fn(), updateMany: jest.fn() },
  };
  prisma.$transaction = jest.fn((arg: unknown) =>
    typeof arg === 'function' ? arg(prisma) : Promise.all(arg as unknown[]),
  );
  return prisma;
}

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
      return new UserAuthService(prisma as never, jwt, new OtpSender(cfg), cfg);
    };

    it('sends a dev OTP, stores only its hash, and flags a new user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const res = await service().sendOtp({ phone: '9876543210' });

      expect(res.data).toMatchObject({
        phone: '9876543210',
        fullPhone: '+919876543210',
        isNewUser: true,
        otp: '123456',
      });
      const stored = prisma.otp.create.mock.calls[0][0].data;
      expect(stored.codeHash).not.toContain('123456');
      expect(stored.destination).toBe('9876543210');
    });

    it('never returns the code and refuses to pretend it was sent in production', async () => {
      await expect(
        service({ NODE_ENV: 'production' }).sendOtp({ phone: '9876543210' }),
      ).rejects.toMatchObject({ code: 'OTP_DELIVERY_UNAVAILABLE' });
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
    const service = () => new UserProfileService(prisma as never);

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

    it('closes the account, its addresses and every session', async () => {
      prisma.user.update.mockResolvedValue(userRow());
      await service().deleteAccount(uid(7), {});
      expect(prisma.user.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(
        Date,
      );
      expect(prisma.userAddress.updateMany).toHaveBeenCalled();
      expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
        userId: uid(7),
        revokedAt: null,
      });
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
