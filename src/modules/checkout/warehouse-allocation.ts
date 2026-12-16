import { DeliveryType } from '@prisma/client';
import { REASON_ORDER } from '@/modules/user/shopping/delivery';
import type { NodeReason, NodeSchedule } from './schedule';

/**
 * Which warehouse ships what. For each seller and delivery type, in this order:
 * eligible warehouses with the stock → fewest shipments → fewest items split between warehouses →
 * earliest delivery → lowest configured cost → warehouse id, so the same question always gets the
 * same answer. The delivery type is never changed. Pure: nothing is reserved here.
 */

/** A warehouse that serves the pincode with one delivery type. */
export interface AllocationNode {
  warehouseId: string;
  /** null = a platform warehouse, which may hold any seller's stock. */
  sellerId: string | null;
  deliveryType: DeliveryType;
  /** null when it cannot take the order; then `reason` says why. */
  schedule: NodeSchedule | null;
  reason: NodeReason | null;
  /** Units for sale by listing id. */
  stock: Map<string, number>;
  /** Orders it can still take; null = not limited. */
  slots: number | null;
  /** Configured cost in paise; null = not configured. */
  cost: number | null;
}

export interface AllocationLine {
  listingId: string;
  sellerId: string;
  quantity: number;
  deliveryType: DeliveryType;
}

export interface Shipment<N extends AllocationNode = AllocationNode> {
  node: N;
  sellerId: string;
  deliveryType: DeliveryType;
  schedule: NodeSchedule;
  lines: { listingId: string; quantity: number }[];
}

export interface AllocationFailure {
  listingId: string;
  deliveryType: DeliveryType;
  reason: NodeReason | 'INSUFFICIENT_STOCK';
  /** Units that can be delivered this way. */
  available: number;
}

export interface Allocation<N extends AllocationNode = AllocationNode> {
  shipments: Shipment<N>[];
  failures: AllocationFailure[];
}

/** Combinations tried before settling for a good answer instead of the best one. */
const MAX_COMBINATIONS = 20_000;

const REASONS: NodeReason[] = [
  ...REASON_ORDER,
  'CAPACITY_NOT_CONFIGURED',
  'NO_WORKING_DAY',
  'GST_NOT_CONFIGURED',
  'OTHER_STATE',
];

const stockOf = (node: AllocationNode, listingId: string) =>
  node.stock.get(listingId) ?? 0;
const costOf = (node: AllocationNode) => node.cost ?? Infinity;
const compare = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
const compareId = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

function byPreference(a: AllocationNode, b: AllocationNode): number {
  return (
    compare(
      a.schedule!.promisedBy.getTime(),
      b.schedule!.promisedBy.getTime(),
    ) ||
    compare(costOf(a), costOf(b)) ||
    compareId(a.warehouseId, b.warehouseId)
  );
}

function* combinations<T>(items: T[], size: number, from = 0): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= items.length - size; i++)
    for (const rest of combinations(items, size - 1, i + 1))
      yield [items[i], ...rest];
}

/** The lines shared out over these warehouses, or null when they do not hold enough. */
function share<N extends AllocationNode>(lines: AllocationLine[], nodes: N[]) {
  const used = new Map<N, { listingId: string; quantity: number }[]>();
  let splits = 0;
  for (const line of lines) {
    const whole = nodes.filter(
      (n) => stockOf(n, line.listingId) >= line.quantity,
    );
    // One warehouse if any can; else the fullest ones first, which needs the fewest.
    const order = whole.length
      ? [whole.sort(byPreference)[0]]
      : [...nodes].sort(
          (a, b) =>
            stockOf(b, line.listingId) - stockOf(a, line.listingId) ||
            byPreference(a, b),
        );
    let left = line.quantity;
    for (const node of order) {
      const quantity = Math.min(left, stockOf(node, line.listingId));
      if (quantity <= 0) continue;
      if (left !== line.quantity) splits++;
      used.set(node, [
        ...(used.get(node) ?? []),
        { listingId: line.listingId, quantity },
      ]);
      left -= quantity;
      if (left === 0) break;
    }
    if (left > 0) return null;
  }
  return { used, splits };
}

type Plan<N extends AllocationNode> = NonNullable<ReturnType<typeof share<N>>>;

function comparePlans<N extends AllocationNode>(a: Plan<N>, b: Plan<N>) {
  const nodes = (p: Plan<N>) => [...p.used.keys()];
  const promises = (p: Plan<N>) =>
    nodes(p).map((n) => n.schedule!.promisedBy.getTime());
  const total = (values: number[]) => values.reduce((x, y) => x + y, 0);
  const ids = (p: Plan<N>) =>
    nodes(p)
      .map((n) => n.warehouseId)
      .sort()
      .join();
  return (
    a.used.size - b.used.size ||
    a.splits - b.splits ||
    compare(Math.max(...promises(a)), Math.max(...promises(b))) ||
    compare(total(promises(a)), total(promises(b))) ||
    compare(total(nodes(a).map(costOf)), total(nodes(b).map(costOf))) ||
    compareId(ids(a), ids(b))
  );
}

function bestPlan<N extends AllocationNode>(
  lines: AllocationLine[],
  nodes: N[],
): Plan<N> | null {
  let tried = 0;
  for (let size = 1; size <= nodes.length; size++) {
    let best: Plan<N> | null = null;
    for (const subset of combinations(nodes, size)) {
      if (++tried > MAX_COMBINATIONS) return best ?? share(lines, nodes);
      const plan = share(lines, subset);
      if (plan && (!best || comparePlans(plan, best) < 0)) best = plan;
    }
    if (best) return best;
  }
  return null;
}

/** `lines` name each listing once. A line that cannot be shipped fails alone; the rest go on. */
export function allocateWarehouses<N extends AllocationNode>(
  lines: AllocationLine[],
  nodes: N[],
): Allocation<N> {
  const shipments: Shipment<N>[] = [];
  const failures: AllocationFailure[] = [];
  const slots = new Map<N, number>(
    nodes.flatMap((n) => (n.slots === null ? [] : [[n, n.slots]])),
  );

  const groups = new Map<string, AllocationLine[]>();
  for (const line of lines) {
    const key = `${line.sellerId}|${line.deliveryType}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!;
    const { sellerId, deliveryType } = group[0];
    const serving = nodes.filter(
      (n) =>
        n.deliveryType === deliveryType &&
        (n.sellerId === null || n.sellerId === sellerId),
    );
    const open = serving.filter((n) => n.schedule && (slots.get(n) ?? 1) > 0);

    const possible = group.filter((line) => {
      const holds = (n: N) => stockOf(n, line.listingId) > 0;
      const available = open.reduce(
        (units, n) => units + stockOf(n, line.listingId),
        0,
      );
      if (available >= line.quantity) return true;
      // Closed warehouses matter only when they hold the item; then they are the real reason.
      const closed = serving.filter((n) => !open.includes(n) && holds(n));
      const reasons = closed.map((n) => n.reason ?? 'NO_CAPACITY');
      failures.push({
        listingId: line.listingId,
        deliveryType,
        reason: !serving.length
          ? 'PINCODE_NOT_SERVED'
          : available === 0 && closed.length
            ? (REASONS.find((r) => reasons.includes(r)) ?? reasons[0])
            : 'INSUFFICIENT_STOCK',
        available,
      });
      return false;
    });
    if (!possible.length) continue;

    const useful = open
      .filter((n) => possible.some((l) => stockOf(n, l.listingId) > 0))
      .sort(byPreference);
    const plan = bestPlan(possible, useful)!;
    for (const node of [...plan.used.keys()].sort((a, b) =>
      compareId(a.warehouseId, b.warehouseId),
    )) {
      if (slots.has(node)) slots.set(node, slots.get(node)! - 1);
      shipments.push({
        node,
        sellerId,
        deliveryType,
        schedule: node.schedule!,
        lines: plan.used.get(node)!,
      });
    }
  }
  return { shipments, failures };
}
