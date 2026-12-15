/// <reference types="jest" />

import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { OtpChannel, OtpPurpose, UserStatus } from '@prisma/client';
import type { PrismaService } from '@/database/prisma.service';
import { OtpSender } from '@/modules/user/auth/otp-sender.service';
import { UserOtpService } from '@/modules/user/auth/otp.service';
import { ALL_ADMIN_PERMISSIONS } from '../admin-permissions';
import { AdminAuthService, parseAdminIdentifier } from './admin-auth.module';

/* eslint-disable @typescript-eslint/no-explicit-any */

// @nestjs/jwt and @nestjs/passport v12 ship ES modules only, which ts-jest (CommonJS) cannot load
// (see user-api.spec.ts). The service gets a fake JwtService; the module only needs to import.
jest.mock('@nestjs/jwt', () => ({
  JwtService: class {},
  JwtModule: { registerAsync: () => class {} },
}));
jest.mock('@nestjs/passport', () => ({
  AuthGuard: () => class {},
  PassportStrategy: () => class {},
  PassportModule: class {},
}));

const config = (env: Record<string, string>) =>
  ({
    get: (k: string) => env[k],
    getOrThrow: (k: string) => env[k],
  }) as unknown as ConfigService;

const ADMIN_ID = '00000000-0000-7000-8000-000000000001';

const adminRow = (over: Record<string, unknown> = {}) => ({
  id: ADMIN_ID,
  name: 'Platform Admin',
  email: 'admin@ad2ship.com',
  mobile: '9876543210',
  status: UserStatus.ACTIVE,
  isEmailVerified: false,
  isMobileVerified: false,
  role: {
    code: 'SUPER_ADMIN',
    permissions: [{ permission: { code: 'catalog.qc' } }],
  },
  ...over,
});

function setup(admin: object | null = adminRow()) {
  const prisma = {
    admin: {
      findFirst: jest.fn().mockResolvedValue(admin),
      update: jest.fn(),
    },
    refreshToken: {
      create: jest.fn().mockResolvedValue({ id: 'session-2' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const otp = { issue: jest.fn(), verify: jest.fn() };
  const jwt = {
    sign: jest.fn().mockReturnValue('signed-token'),
    decode: jest.fn().mockReturnValue({ exp: 2_000_000_000 }),
  };
  const service = new AdminAuthService(
    prisma as unknown as PrismaService,
    jwt as unknown as JwtService,
    otp as unknown as UserOtpService,
  );
  return { prisma, otp, jwt, service };
}

describe('admin login identifier', () => {
  it('accepts an email or an Indian mobile in any common format', () => {
    expect(parseAdminIdentifier('  Admin@Ad2Ship.com ')).toEqual({
      kind: 'EMAIL',
      email: 'admin@ad2ship.com',
    });
    for (const raw of ['+91 98765 43210', '09876543210', '9876543210'])
      expect(parseAdminIdentifier(raw)).toEqual({
        kind: 'PHONE',
        phone: '9876543210',
      });
  });

  it('rejects anything else', () => {
    for (const raw of ['admin@', '12345', 'hello'])
      expect(() => parseAdminIdentifier(raw)).toThrow(
        expect.objectContaining({ code: 'ADMIN_IDENTIFIER_INVALID' }),
      );
  });
});

describe('admin send-otp', () => {
  it('emails the code to an admin found by email, in the admin namespace', async () => {
    const { otp, service } = setup();
    const res = await service.sendOtp({ identifier: 'admin@ad2ship.com' });
    expect(otp.issue).toHaveBeenCalledWith(OtpChannel.EMAIL, {
      destination: 'admin@ad2ship.com',
      purpose: OtpPurpose.LOGIN,
      namespace: 'admin',
    });
    expect(res.data).toEqual({
      channel: OtpChannel.EMAIL,
      destination: 'admin@ad2ship.com',
      expiresInSeconds: 600,
    });
  });

  it('sends an SMS to an admin found by mobile', async () => {
    const { prisma, otp, service } = setup();
    await service.sendOtp({ identifier: '+91 98765 43210' });
    expect(prisma.admin.findFirst.mock.calls[0][0].where.mobile).toEqual({
      in: ['9876543210', '919876543210', '+919876543210'],
    });
    expect(otp.issue).toHaveBeenCalledWith(
      OtpChannel.SMS,
      expect.objectContaining({ destination: '9876543210' }),
    );
  });

  it('answers the same for an unknown admin, but sends nothing', async () => {
    const known = await setup().service.sendOtp({ identifier: 'a@b.com' });
    const { otp, service } = setup(null);
    const unknown = await service.sendOtp({ identifier: 'a@b.com' });
    expect(otp.issue).not.toHaveBeenCalled();
    expect(unknown).toEqual(known);
  });
});

describe('admin verify-otp', () => {
  it('checks the code, records the login and marks the email verified', async () => {
    const { prisma, otp, service } = setup();
    const res = await service.verifyOtp({
      identifier: 'admin@ad2ship.com',
      otp: '123456',
    });
    expect(otp.verify).toHaveBeenCalledWith(
      {
        destination: 'admin@ad2ship.com',
        purpose: OtpPurpose.LOGIN,
        namespace: 'admin',
      },
      '123456',
    );
    expect(prisma.admin.update).toHaveBeenCalledWith({
      where: { id: ADMIN_ID },
      data: expect.objectContaining({
        lastLogin: expect.any(Date),
        isEmailVerified: true,
      }),
    });
    expect(res.token).toBe('signed-token');
    expect(res.admin).toMatchObject({ id: ADMIN_ID, role: 'SUPER_ADMIN' });
  });

  it('gives SUPER_ADMIN every admin permission, even ones its DB role lacks', async () => {
    // The row's role only has catalog.qc, as in a database not re-seeded after new codes.
    const { service } = setup();
    const res = await service.verifyOtp({
      identifier: 'admin@ad2ship.com',
      otp: '123456',
    });
    expect([...res.admin.permissions].sort()).toEqual(
      [...ALL_ADMIN_PERMISSIONS].sort(),
    );
  });

  it('gives any other role only the permissions stored for it', async () => {
    const { service } = setup(
      adminRow({
        role: {
          code: 'CATALOG_QC',
          permissions: [{ permission: { code: 'catalog.qc' } }],
        },
      }),
    );
    const res = await service.verifyOtp({
      identifier: 'admin@ad2ship.com',
      otp: '123456',
    });
    expect(res.admin.permissions).toEqual(['catalog.qc']);
  });

  it('stores the session by token hash (never the token) with a unique jti', async () => {
    const { prisma, jwt, service } = setup();
    await service.verifyOtp(
      { identifier: 'admin@ad2ship.com', otp: '123456' },
      { ip: '10.0.0.1', userAgent: 'jest' },
    );
    expect(jwt.sign).toHaveBeenCalledWith(
      { sub: ADMIN_ID, email: 'admin@ad2ship.com' },
      { jwtid: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    );
    const data = prisma.refreshToken.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      adminId: ADMIN_ID,
      ipAddress: '10.0.0.1',
      userAgent: 'jest',
      expiresAt: new Date(2_000_000_000 * 1000),
    });
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.tokenHash).not.toBe('signed-token');
  });

  it('marks the mobile verified when logging in by phone', async () => {
    const { prisma, service } = setup();
    await service.verifyOtp({ identifier: '9876543210', otp: '123456' });
    const data = prisma.admin.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ isMobileVerified: true });
    expect(data).not.toHaveProperty('isEmailVerified');
  });

  it('does not log in with a wrong code', async () => {
    const { otp, prisma, service } = setup();
    otp.verify.mockRejectedValue(
      Object.assign(new Error('x'), { code: 'OTP_INVALID' }),
    );
    await expect(
      service.verifyOtp({ identifier: 'admin@ad2ship.com', otp: '000000' }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });
    expect(prisma.admin.findFirst).not.toHaveBeenCalled();
  });

  it('an inactive admin is told so only after a correct code', async () => {
    const { prisma, service } = setup(
      adminRow({ status: UserStatus.INACTIVE }),
    );
    await expect(
      service.verifyOtp({ identifier: 'admin@ad2ship.com', otp: '123456' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_INACTIVE' });
    expect(prisma.admin.update).not.toHaveBeenCalled();
  });
});

describe('admin logout / refresh', () => {
  const principal = {
    id: ADMIN_ID,
    name: 'Platform Admin',
    email: 'admin@ad2ship.com',
    role: 'SUPER_ADMIN',
    roles: ['SUPER_ADMIN'],
    permissions: [],
    sessionId: 'session-1',
  };

  it('logout revokes only the current session', async () => {
    const { prisma, service } = setup();
    await service.logout(principal);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-1', adminId: ADMIN_ID, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('refresh opens a new session and closes the old one', async () => {
    const { prisma, service } = setup();
    const token = await service.refresh(principal);
    expect(token).toBe('signed-token');
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
      id: 'session-1',
      adminId: ADMIN_ID,
      revokedAt: null,
    });
  });
});

describe('OTP namespace (otps table shared with the customer app)', () => {
  it('stores admin codes as "admin:<destination>" but delivers to the real destination', async () => {
    const rows: any[] = [];
    const prisma = {
      otp: {
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(({ data }: { data: any }) => {
          rows.push({ id: 'otp-1', attempts: 0, consumedAt: null, ...data });
          return Promise.resolve(rows[rows.length - 1]);
        }),
        findFirst: jest.fn(({ where }: { where: any }) =>
          Promise.resolve(
            rows.find((r) => r.destination === where.destination) ?? null,
          ),
        ),
        update: jest.fn(),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    const cfg = config({ JWT_SECRET: 'test-secret', OTP_DEV_MODE: 'true' });
    const sender = new OtpSender(cfg);
    const deliver = jest.spyOn(sender, 'deliver');
    const otp = new UserOtpService(prisma as never, sender, cfg);

    const admin = {
      destination: '9876543210',
      purpose: OtpPurpose.LOGIN,
      namespace: 'admin',
    };
    await otp.issue(OtpChannel.SMS, admin);
    expect(rows[0].destination).toBe('admin:9876543210');
    expect(deliver).toHaveBeenCalledWith(
      OtpChannel.SMS,
      '9876543210',
      '123456',
    );

    // The same phone in the customer app finds no admin code.
    await expect(
      otp.verify(
        { destination: '9876543210', purpose: OtpPurpose.LOGIN },
        '123456',
      ),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });
    prisma.otp.updateMany.mockResolvedValue({ count: 1 });
    await expect(otp.verify(admin, '123456')).resolves.toBeUndefined();
  });
});
