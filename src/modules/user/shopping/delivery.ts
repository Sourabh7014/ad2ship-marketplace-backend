import {
  DeliveryType,
  NodeStatus,
  Prisma,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import type { PrismaService } from '@/database/prisma.service';
import type { ProductSearch } from './product-search';

/**
 * Where and when an order can be delivered, from the warehouses that serve the pincode
 * (node_service_areas). STANDARD only tells whether the pincode is served: browsing is never
 * cut down by it. SAME_DAY is strict: `nodeIds` are the warehouses that can still deliver today,
 * and price and stock may come from those alone.
 */

export type DeliveryStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';

export const DELIVERY_REASONS = [
  /** SAME_DAY is switched off for everybody (admin settings). */
  'TURNED_OFF',
  'PINCODE_REQUIRED',
  'PINCODE_NOT_SERVED',
  'CLOSED_TODAY',
  'CUTOFF_PASSED',
  'NO_CAPACITY',
] as const;
export type DeliveryReason = (typeof DELIVERY_REASONS)[number];

export interface DeliveryCheck {
  type: DeliveryType;
  status: DeliveryStatus;
  /** Why it is not AVAILABLE; null when it is. */
  reason: DeliveryReason | null;
  /** SAME_DAY: the latest time any of the warehouses would deliver by. Never guessed. */
  promiseBy: Date | null;
  /** SAME_DAY: the warehouses to sell from (empty = none). null = every warehouse. */
  nodeIds: string[] | null;
}

/** A warehouse's same-day settings. Times are IST "HH:MM"; weeklyOffDays: 0 = Sunday. */
export interface SameDayNode {
  id: string;
  openTime: string;
  closeTime: string;
  weeklyOffDays: number[];
  sameDayCutoff: string | null;
  sameDayHandlingMinutes: number;
  sameDayDailyCapacity: number | null;
  /** Today's row, when one exists. */
  capacities: { maxOrders: number; bookedOrders: number }[];
}

const MINUTE = 60_000;
export const IST_OFFSET = 330 * MINUTE;
const DAY_MINUTES = 24 * 60;

/** The Indian calendar day of `now`: its date (as a DATE column stores it), weekday and minutes since midnight. */
export function istClock(now: Date) {
  const ist = new Date(now.getTime() + IST_OFFSET);
  const date = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
  return {
    date,
    weekday: ist.getUTCDay(),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

export const minutesOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Whether the warehouse can still deliver an order placed now on the same Indian day: open today,
 * before its cutoff, packed before it closes, with orders left, and delivered before midnight.
 */
export function sameDayPromise(
  node: SameDayNode,
  tatHours: number,
  now: Date,
): { promiseBy: Date } | { reason: DeliveryReason } {
  const clock = istClock(now);
  if (node.weeklyOffDays.includes(clock.weekday))
    return { reason: 'CLOSED_TODAY' };
  if (!node.sameDayCutoff || clock.minutes >= minutesOf(node.sameDayCutoff))
    return { reason: 'CUTOFF_PASSED' };

  const packed =
    Math.max(clock.minutes, minutesOf(node.openTime)) +
    node.sameDayHandlingMinutes;
  const delivered = packed + tatHours * 60;
  if (packed > minutesOf(node.closeTime) || delivered >= DAY_MINUTES)
    return { reason: 'CUTOFF_PASSED' };

  const today = node.capacities[0];
  const left = today
    ? today.maxOrders - today.bookedOrders
    : (node.sameDayDailyCapacity ?? 1);
  if (left <= 0) return { reason: 'NO_CAPACITY' };

  return {
    promiseBy: new Date(clock.date.getTime() - IST_OFFSET + delivered * MINUTE),
  };
}

/** When no warehouse can deliver: the reason closest to "almost possible". */
export const REASON_ORDER: DeliveryReason[] = [
  'NO_CAPACITY',
  'CUTOFF_PASSED',
  'CLOSED_TODAY',
];

/** Combines the warehouses serving a pincode into one answer. */
export function sameDayCheck(
  areas: { tatHours: number; warehouse: SameDayNode }[],
  now: Date,
): DeliveryCheck {
  const nodeIds: string[] = [];
  const reasons = new Set<DeliveryReason>();
  let promiseBy: Date | null = null;
  for (const area of areas) {
    const result = sameDayPromise(area.warehouse, area.tatHours, now);
    if ('reason' in result) {
      reasons.add(result.reason);
      continue;
    }
    nodeIds.push(area.warehouse.id);
    if (!promiseBy || result.promiseBy > promiseBy)
      promiseBy = result.promiseBy;
  }
  return {
    type: DeliveryType.SAME_DAY,
    status: nodeIds.length ? 'AVAILABLE' : 'UNAVAILABLE',
    reason: nodeIds.length
      ? null
      : (REASON_ORDER.find((r) => reasons.has(r)) ?? 'PINCODE_NOT_SERVED'),
    promiseBy,
    nodeIds: nodeIds.sort(),
  };
}

/** Warehouses that can ship at all: active, with pickup on, and (a seller's) of an active seller. */
export const SHIPPING_NODE = {
  status: NodeStatus.ACTIVE,
  deletedAt: null,
  isPickupEnabled: true,
  OR: [
    { sellerId: null },
    {
      seller: {
        deletedAt: null,
        accountStatus: SellerAccountStatus.ACTIVE,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
      },
    },
  ],
} satisfies Prisma.WarehouseWhereInput;

/** The admin's switch for same-day (quick) delivery. No row = on. */
export async function isSameDayOn(
  db: Pick<PrismaService, 'deliverySetting'>,
): Promise<boolean> {
  const row = await db.deliverySetting.findUnique({
    where: { deliveryType: DeliveryType.SAME_DAY },
    select: { isEnabled: true },
  });
  return row?.isEnabled ?? true;
}

export async function checkDelivery(
  prisma: Pick<PrismaService, 'nodeServiceArea' | 'deliverySetting'>,
  input: { deliveryType?: DeliveryType; pincode?: string },
  now = new Date(),
): Promise<DeliveryCheck> {
  const type = input.deliveryType ?? DeliveryType.STANDARD;
  const sameDay = type === DeliveryType.SAME_DAY;
  if (sameDay && !(await isSameDayOn(prisma)))
    return {
      type,
      status: 'UNAVAILABLE',
      reason: 'TURNED_OFF',
      promiseBy: null,
      nodeIds: [],
    };
  if (!input.pincode)
    return {
      type,
      status: 'UNKNOWN',
      reason: 'PINCODE_REQUIRED',
      promiseBy: null,
      nodeIds: sameDay ? [] : null,
    };

  const where = {
    pincode: input.pincode,
    deliveryType: type,
    isActive: true,
  };
  if (!sameDay) {
    const served = await prisma.nodeServiceArea.findFirst({
      where: { ...where, warehouse: SHIPPING_NODE },
      select: { id: true },
    });
    return {
      type,
      status: served ? 'AVAILABLE' : 'UNAVAILABLE',
      reason: served ? null : 'PINCODE_NOT_SERVED',
      promiseBy: null,
      nodeIds: null,
    };
  }

  const areas = await prisma.nodeServiceArea.findMany({
    where: {
      ...where,
      warehouse: { ...SHIPPING_NODE, sameDayStatus: SameDayStatus.APPROVED },
    },
    select: {
      tatHours: true,
      warehouse: {
        select: {
          id: true,
          openTime: true,
          closeTime: true,
          weeklyOffDays: true,
          sameDayCutoff: true,
          sameDayHandlingMinutes: true,
          sameDayDailyCapacity: true,
          capacities: {
            where: {
              date: istClock(now).date,
              deliveryType: DeliveryType.SAME_DAY,
            },
            select: { maxOrders: true, bookedOrders: true },
          },
        },
      },
    },
  });
  return sameDayCheck(areas, now);
}

/**
 * ?deliveryType=SAME_DAY as a product search: only what the warehouses that can still deliver to
 * the pincode today have in stock. STANDARD narrows nothing: a shopper may browse from anywhere.
 */
export async function deliveryScope(
  prisma: Pick<PrismaService, 'nodeServiceArea' | 'deliverySetting'>,
  query: { deliveryType?: DeliveryType; pincode?: string },
): Promise<Pick<ProductSearch, 'nodeIds' | 'inStock'>> {
  if (query.deliveryType !== DeliveryType.SAME_DAY) return {};
  const { nodeIds, reason } = await checkDelivery(prisma, query);
  if (reason === 'PINCODE_REQUIRED')
    throw new AppError('SAME_DAY_PINCODE_REQUIRED', { field: 'pincode' });
  return { nodeIds: nodeIds ?? [], inStock: true };
}
