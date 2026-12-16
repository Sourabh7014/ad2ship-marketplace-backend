import {
  IST_OFFSET,
  SameDayNode,
  istClock,
  minutesOf,
  sameDayPromise,
} from '@/modules/user/shopping/delivery';
import type { DeliveryReason } from '@/modules/user/shopping/delivery';

/**
 * When a warehouse accepts, packs and delivers an order placed now, from its own hours, days off,
 * handling time and the transit time of the pincode. Nothing here is a fixed promise.
 */

export interface NodeSchedule {
  /** Half-way to packBy: what is left after it is the time to pack. */
  acceptBy: Date;
  packBy: Date;
  promisedBy: Date;
}

/** Why a warehouse cannot take the order. The browsing reasons, plus what only checkout checks. */
export type NodeReason =
  | DeliveryReason
  /** Same-day: no daily order limit is set. Browsing lets this pass; a booking cannot. */
  | 'CAPACITY_NOT_CONFIGURED'
  /** Closed on every day of the week. */
  | 'NO_WORKING_DAY'
  /** No verified GST registration, or one checkout has no approved rule for. */
  | 'GST_NOT_CONFIGURED'
  /** A seller without regular GST may only sell inside its own state. */
  | 'OTHER_STATE';

export interface StandardNode {
  closeTime: string;
  weeklyOffDays: number[];
  handlingDays: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const withAcceptBy = (
  now: Date,
  packBy: Date,
  promisedBy: Date,
): NodeSchedule => ({
  acceptBy: new Date(
    Math.floor(
      now.getTime() + Math.max(0, packBy.getTime() - now.getTime()) / 2,
    ),
  ),
  packBy,
  promisedBy,
});

/**
 * Packed by closing time `handlingDays` working days after the first working day (today, while the
 * warehouse is still open); delivered the transit hours later.
 */
export function standardSchedule(
  node: StandardNode,
  tatHours: number,
  now: Date,
): NodeSchedule | { reason: NodeReason } {
  if (new Set(node.weeklyOffDays).size >= 7)
    return { reason: 'NO_WORKING_DAY' };
  const clock = istClock(now);
  const closes = minutesOf(node.closeTime);
  const works = (day: number) =>
    !node.weeklyOffDays.includes((clock.weekday + day) % 7);

  let day = 0;
  if (!works(0) || clock.minutes >= closes) {
    day = 1;
    while (!works(day)) day++;
  }
  for (let left = node.handlingDays; left > 0; ) {
    day++;
    if (works(day)) left--;
  }
  const packBy = new Date(
    clock.date.getTime() - IST_OFFSET + day * DAY + closes * MINUTE,
  );
  return withAcceptBy(
    now,
    packBy,
    new Date(packBy.getTime() + tatHours * HOUR),
  );
}

/** delivery.ts decides; on top of it a missing daily limit counts as "cannot be booked". */
export function sameDaySchedule(
  node: SameDayNode,
  tatHours: number,
  now: Date,
): NodeSchedule | { reason: NodeReason } {
  if (!node.capacities.length && node.sameDayDailyCapacity === null)
    return { reason: 'CAPACITY_NOT_CONFIGURED' };
  const result = sameDayPromise(node, tatHours, now);
  if ('reason' in result) return result;
  return withAcceptBy(
    now,
    new Date(result.promiseBy.getTime() - tatHours * HOUR),
    result.promiseBy,
  );
}

/** Same-day orders the warehouse can still take today. */
export function sameDaySlots(
  node: Pick<SameDayNode, 'capacities' | 'sameDayDailyCapacity'>,
): number {
  const today = node.capacities[0];
  return today
    ? Math.max(0, today.maxOrders - today.bookedOrders)
    : (node.sameDayDailyCapacity ?? 0);
}
