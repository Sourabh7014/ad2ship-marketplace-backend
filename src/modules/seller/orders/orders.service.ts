import { Injectable } from '@nestjs/common';
import { FulfillmentStatus, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { FULFILLMENT_STATUS_LABEL } from '@/common/messages/labels';
import { PrismaService } from '@/database/prisma.service';
import {
  SellerOrderCounts,
  SellerOrderDetailResource,
  SellerOrderResource,
  SellerOrdersQueryDto,
} from './orders.resource';

const TAB: Record<
  FulfillmentStatus,
  Exclude<keyof SellerOrderCounts, 'ALL'>
> = {
  CREATED: 'NEW',
  ACCEPTED: 'TO_PACK',
  PACKED: 'PACKED',
  HANDED_OVER: 'IN_TRANSIT',
  IN_TRANSIT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  RTO_IN_TRANSIT: 'RTO',
  RTO_DELIVERED: 'RTO',
};

function scope(
  sellerId: string,
  q?: string,
): Prisma.FulfillmentOrderWhereInput {
  // A prepaid reservation is visible only after capture. Keep placed orders
  // in the history even when they are subsequently cancelled.
  const where: Prisma.FulfillmentOrderWhereInput = {
    sellerId,
    order: { placedAt: { not: null }, status: { not: 'PENDING_PAYMENT' } },
  };
  if (q) {
    const match = { contains: q, mode: Prisma.QueryMode.insensitive };
    where.OR = [
      { fulfillmentNumber: match },
      { shipments: { some: { direction: 'FORWARD', awbNumber: match } } },
      { order: { orderNumber: match } },
      {
        order: {
          shippingAddress: {
            path: ['name'],
            string_contains: q,
            mode: 'insensitive',
          },
        },
      },
      {
        items: {
          some: {
            sellerId,
            OR: [{ sellerSku: match }, { productTitle: match }],
          },
        },
      },
    ];
  }
  return where;
}

const selectPackage = (sellerId: string) =>
  ({
    id: true,
    fulfillmentNumber: true,
    status: true,
    deliveryType: true,
    acceptBy: true,
    packBy: true,
    promisedBy: true,
    itemsTotal: true,
    shippingFee: true,
    codFee: true,
    payableTotal: true,
    order: {
      select: {
        orderNumber: true,
        placedAt: true,
        shippingAddress: true,
        paymentMethod: true,
      },
    },
    items: {
      where: { sellerId },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        productTitle: true,
        sellerSku: true,
        size: true,
        quantity: true,
      },
    },
  }) satisfies Prisma.FulfillmentOrderSelect;

type PackageRow = Prisma.FulfillmentOrderGetPayload<{
  select: ReturnType<typeof selectPackage>;
}>;

function addressField(address: Prisma.JsonValue, key: string) {
  if (!address || typeof address !== 'object' || Array.isArray(address))
    return null;
  const value = address[key];
  return typeof value === 'string' ? value : null;
}

function orderView({ order, ...row }: PackageRow): SellerOrderResource {
  return {
    ...row,
    orderNumber: order.orderNumber,
    placedAt: order.placedAt!,
    paymentMethod: order.paymentMethod,
    customerName: addressField(order.shippingAddress, 'name'),
    destinationCity: addressField(order.shippingAddress, 'city'),
    statusLabel: FULFILLMENT_STATUS_LABEL[row.status],
    itemsTotal: row.itemsTotal?.toNumber() ?? null,
    shippingFee: row.shippingFee?.toNumber() ?? null,
    codFee: row.codFee?.toNumber() ?? null,
    payableTotal: row.payableTotal?.toNumber() ?? null,
  };
}

@Injectable()
export class SellerOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async detail(
    sellerId: string,
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<SellerOrderDetailResource> {
    const part = await db.fulfillmentOrder.findFirst({
      where: { ...scope(sellerId), id },
      select: {
        ...selectPackage(sellerId),
        acceptedAt: true,
        packedAt: true,
        handedOverAt: true,
        cancelledAt: true,
        cancelReason: true,
        warehouse: { select: { name: true, code: true } },
        shipments: {
          where: { direction: 'FORWARD', status: { not: 'CANCELLED' } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { partnerCode: true, awbNumber: true },
        },
      },
    });
    if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
    const {
      warehouse,
      shipments,
      acceptedAt,
      packedAt,
      handedOverAt,
      cancelledAt,
      cancelReason,
      ...row
    } = part;
    const preparing = row.status === 'ACCEPTED' || row.status === 'PACKED';
    return {
      ...orderView(row),
      warehouseName: warehouse.name,
      warehouseCode: warehouse.code,
      shipTo: preparing
        ? [
            'addressLine1',
            'addressLine2',
            'landmark',
            'city',
            'state',
            'pincode',
            'country',
          ]
            .map((key) => addressField(row.order.shippingAddress, key))
            .filter(Boolean)
            .join(', ') || null
        : null,
      acceptedAt,
      packedAt,
      handedOverAt,
      cancelledAt,
      cancelReason,
      partnerCode: shipments[0]?.partnerCode ?? null,
      awbNumber: shipments[0]?.awbNumber ?? null,
    };
  }

  async counts(sellerId: string, q?: string) {
    const groups = await this.prisma.fulfillmentOrder.groupBy({
      by: ['status'],
      where: scope(sellerId, q),
      _count: { _all: true },
    });
    const counts = new SellerOrderCounts();
    for (const group of groups) {
      counts.ALL += group._count._all;
      counts[TAB[group.status]] += group._count._all;
    }
    return counts;
  }

  async list(sellerId: string, query: SellerOrdersQueryDto) {
    const { tab = 'ALL', page = 1, limit = 10 } = query;
    const q = query.q?.trim();
    const where = scope(sellerId, q);
    if (tab !== 'ALL')
      where.status = {
        in: Object.values(FulfillmentStatus).filter((s) => TAB[s] === tab),
      };
    const [counts, rows] = await Promise.all([
      this.counts(sellerId, q),
      this.prisma.fulfillmentOrder.findMany({
        where,
        select: selectPackage(sellerId),
        orderBy: [{ order: { placedAt: 'desc' } }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: { orders: rows.map(orderView), counts },
      meta: {
        total_items: counts[tab],
        total_pages: Math.ceil(counts[tab] / limit),
        current_page: page,
        per_page: limit,
      },
    };
  }
}
