import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AppService } from '@/app.service';
import { HomeSettingsService } from '../homepage/home-settings.service';
import { SellerKycService } from '@/modules/seller/kyc/kyc.service';
import { deliveryView } from '@/modules/user/home/home.service';
import { SameDayDeliveryDto } from './dto';
import { AdminSettingsService } from './settings.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const ADMIN = { userId: 'admin-1' } as any;

/** delivery_settings as a table, with the column default of the migration. */
function setup(rows: Record<string, any>[] = []) {
  const find = (where: any) =>
    rows.find((r) => r.deliveryType === where.deliveryType);
  const prisma: any = {
    deliverySetting: {
      findUnique: async ({ where }: any) => find(where) ?? null,
      findMany: async () => rows,
      upsert: async ({ where, create, update }: any) => {
        const row = find(where);
        if (row) return Object.assign(row, update);
        rows.push({ isEnabled: true, ...create });
        return rows.at(-1);
      },
    },
  };
  prisma.$transaction = (work: any) => work(prisma);
  const audit = { record: jest.fn() } as any;
  return {
    rows,
    prisma,
    audit,
    settings: new AdminSettingsService(prisma, audit),
    app: new AppService(prisma),
  };
}

describe('the same-day delivery switch', () => {
  it('is on until it is switched off, and everybody is told at once', async () => {
    const s = setup();
    expect(await s.settings.sameDayDelivery()).toEqual({ isEnabled: true });
    expect(await s.app.features()).toEqual({ sameDayDelivery: true });

    expect(await s.settings.switchSameDayDelivery(ADMIN, false)).toEqual({
      isEnabled: false,
    });
    expect(await s.settings.sameDayDelivery()).toEqual({ isEnabled: false });
    expect(await s.app.features()).toEqual({ sameDayDelivery: false });
    expect(s.audit.record).toHaveBeenCalledWith(
      ADMIN,
      expect.objectContaining({
        action: 'SAME_DAY_DELIVERY_SWITCHED',
        changes: { isEnabled: false },
      }),
      s.prisma,
    );

    await s.settings.switchSameDayDelivery(ADMIN, true);
    expect(await s.app.features()).toEqual({ sameDayDelivery: true });
  });

  it('keeps the limits and the text, and saving those does not switch it', async () => {
    const s = setup([
      { deliveryType: 'SAME_DAY', isEnabled: true, minOrderValue: 199 },
    ]);
    await s.settings.switchSameDayDelivery(ADMIN, false);
    expect(s.rows).toEqual([
      { deliveryType: 'SAME_DAY', isEnabled: false, minOrderValue: 199 },
    ]);
    const home = new HomeSettingsService(s.prisma, s.audit, {} as any);
    await home.saveDeliverySettings(ADMIN, {
      settings: [{ deliveryType: 'SAME_DAY', minOrderValue: 299 }],
    });
    expect(s.rows[0]).toMatchObject({ isEnabled: false, minOrderValue: 299 });
  });

  it('takes true or false only', async () => {
    const bad = async (body: object) =>
      (await validate(plainToInstance(SameDayDeliveryDto, body))).length > 0;
    expect(await bad({ isEnabled: false })).toBe(false);
    expect(await bad({ isEnabled: true })).toBe(false);
    expect(await bad({ isEnabled: 'false' })).toBe(true);
    expect(await bad({})).toBe(true);
  });

  it('refuses a seller who asks for same-day while it is off', async () => {
    const s = setup([{ deliveryType: 'SAME_DAY', isEnabled: false }]);
    const kyc = new SellerKycService(
      s.prisma,
      {} as any,
      {} as any,
      { get: () => undefined } as any,
    );
    await expect(
      kyc.requestSameDay({} as any, 'w1', {} as any),
    ).rejects.toMatchObject({ code: 'SAME_DAY_OFF' });
  });

  it('shows no advertising text or limits while it is off', () => {
    const saved = {
      message: 'Get it today',
      minOrderValue: 199,
      freeDeliveryAbove: 499,
    } as any;
    const check = { type: 'SAME_DAY', promiseBy: null, nodeIds: [] } as any;
    expect(
      deliveryView(
        { ...check, status: 'UNAVAILABLE', reason: 'TURNED_OFF' },
        saved,
      ),
    ).toMatchObject({
      reason: 'TURNED_OFF',
      message: null,
      minOrderValue: null,
      freeDeliveryAbove: null,
    });
    expect(
      deliveryView(
        { ...check, status: 'UNAVAILABLE', reason: 'CUTOFF_PASSED' },
        saved,
      ).message,
    ).toBe('Get it today');
  });
});
