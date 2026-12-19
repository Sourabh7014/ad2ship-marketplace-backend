/// <reference types="jest" />

import { DeliveryType } from '@prisma/client';
import {
  SameDayNode,
  checkDelivery,
  deliveryScope,
  isSameDayOn,
  istClock,
  sameDayCheck,
  sameDayPromise,
} from './delivery';

/** A Tuesday; "HH:MM" in India. */
const at = (time: string) => new Date(`2026-12-15T${time}:00+05:30`);

const node = (over: Partial<SameDayNode> = {}): SameDayNode => ({
  id: 'node-1',
  openTime: '10:00',
  closeTime: '20:00',
  weeklyOffDays: [],
  sameDayCutoff: '14:00',
  sameDayHandlingMinutes: 60,
  sameDayDailyCapacity: 10,
  capacities: [],
  ...over,
});

describe('same-day delivery', () => {
  it('reads the clock in India, also around midnight UTC', () => {
    expect(istClock(new Date('2026-12-14T19:00:00Z'))).toEqual({
      date: new Date('2026-12-15T00:00:00Z'),
      weekday: 2,
      minutes: 30,
    });
  });

  it('promises packing time plus delivery time', () => {
    expect(sameDayPromise(node(), 3, at('11:30'))).toEqual({
      promiseBy: at('15:30'),
    });
    // Ordered before opening: packing starts when the warehouse opens.
    expect(sameDayPromise(node(), 3, at('07:00'))).toEqual({
      promiseBy: at('14:00'),
    });
  });

  it.each([
    [
      'on its weekly off day',
      { weeklyOffDays: [2] },
      3,
      '11:00',
      'CLOSED_TODAY',
    ],
    ['at its cutoff', {}, 3, '14:00', 'CUTOFF_PASSED'],
    ['without a cutoff', { sameDayCutoff: null }, 3, '11:00', 'CUTOFF_PASSED'],
    [
      'when it closes before the order is packed',
      { closeTime: '13:00', sameDayHandlingMinutes: 120 },
      3,
      '11:30',
      'CUTOFF_PASSED',
    ],
    ['when it would arrive tomorrow', {}, 12, '11:00', 'CUTOFF_PASSED'],
    [
      "when today's capacity is booked",
      { capacities: [{ maxOrders: 5, bookedOrders: 5 }] },
      3,
      '11:00',
      'NO_CAPACITY',
    ],
  ])('is not offered %s', (_when, over, tatHours, time, reason) => {
    expect(
      sameDayPromise(node(over as Partial<SameDayNode>), tatHours, at(time)),
    ).toEqual({ reason });
  });

  it('sells from the warehouses that can deliver and promises the slowest', () => {
    const check = sameDayCheck(
      [
        { tatHours: 5, warehouse: node({ id: 'b' }) },
        { tatHours: 2, warehouse: node({ id: 'a' }) },
        { tatHours: 1, warehouse: node({ id: 'c', weeklyOffDays: [2] }) },
      ],
      at('11:00'),
    );
    expect(check).toMatchObject({
      status: 'AVAILABLE',
      reason: null,
      promiseBy: at('17:00'),
      nodeIds: ['a', 'b'],
    });
  });

  it('says why when none can', () => {
    const closed = { tatHours: 1, warehouse: node({ weeklyOffDays: [2] }) };
    const late = { tatHours: 1, warehouse: node({ sameDayCutoff: '09:00' }) };
    expect(sameDayCheck([], at('11:00')).reason).toBe('PINCODE_NOT_SERVED');
    expect(sameDayCheck([closed], at('11:00')).reason).toBe('CLOSED_TODAY');
    expect(sameDayCheck([closed, late], at('11:00'))).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'CUTOFF_PASSED',
      promiseBy: null,
      nodeIds: [],
    });
  });
});

describe('delivery of a request', () => {
  const db = (setting: { isEnabled: boolean } | null = null) => ({
    nodeServiceArea: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    deliverySetting: { findUnique: jest.fn().mockResolvedValue(setting) },
  });
  const prisma = (mock: ReturnType<typeof db>) => mock as never;

  it('promises nothing without a pincode and looks for no warehouse', async () => {
    const mock = db();
    expect(await checkDelivery(prisma(mock), {})).toMatchObject({
      type: 'STANDARD',
      status: 'UNKNOWN',
      nodeIds: null,
    });
    expect(
      await checkDelivery(prisma(mock), {
        deliveryType: DeliveryType.SAME_DAY,
      }),
    ).toMatchObject({ status: 'UNKNOWN', nodeIds: [] });
    expect(mock.nodeServiceArea.findFirst).not.toHaveBeenCalled();
    expect(mock.nodeServiceArea.findMany).not.toHaveBeenCalled();
  });

  it('standard delivery never narrows the products', async () => {
    const mock = db();
    expect(
      await checkDelivery(prisma(mock), { pincode: '999999' }),
    ).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'PINCODE_NOT_SERVED',
      nodeIds: null,
    });
    expect(
      await deliveryScope(prisma(mock), {
        deliveryType: DeliveryType.STANDARD,
        pincode: '999999',
      }),
    ).toEqual({});
  });

  it('a same-day list needs a pincode and shows only stock that can arrive', async () => {
    const mock = db();
    const query = { deliveryType: DeliveryType.SAME_DAY };
    await expect(deliveryScope(prisma(mock), query)).rejects.toMatchObject({
      code: 'SAME_DAY_PINCODE_REQUIRED',
    });
    expect(
      await deliveryScope(prisma(mock), { ...query, pincode: '110001' }),
    ).toEqual({ nodeIds: [], inStock: true });
  });

  it('is on until an admin switches it off', async () => {
    expect(await isSameDayOn(prisma(db()))).toBe(true);
    expect(await isSameDayOn(prisma(db({ isEnabled: true })))).toBe(true);
    expect(await isSameDayOn(prisma(db({ isEnabled: false })))).toBe(false);
  });

  it('switched off, same-day sells nothing and does not ask for a pincode', async () => {
    const mock = db({ isEnabled: false });
    const query = { deliveryType: DeliveryType.SAME_DAY };
    for (const pincode of [undefined, '110001']) {
      expect(await checkDelivery(prisma(mock), { ...query, pincode })).toEqual({
        type: 'SAME_DAY',
        status: 'UNAVAILABLE',
        reason: 'TURNED_OFF',
        promiseBy: null,
        nodeIds: [],
      });
      expect(await deliveryScope(prisma(mock), { ...query, pincode })).toEqual({
        nodeIds: [],
        inStock: true,
      });
    }
    expect(mock.nodeServiceArea.findMany).not.toHaveBeenCalled();
  });

  it('switched off, standard delivery goes on as before', async () => {
    const mock = db({ isEnabled: false });
    mock.nodeServiceArea.findFirst.mockResolvedValue({ id: 'a1' });
    expect(
      await checkDelivery(prisma(mock), { pincode: '110001' }),
    ).toMatchObject({ type: 'STANDARD', status: 'AVAILABLE', nodeIds: null });
  });
});
