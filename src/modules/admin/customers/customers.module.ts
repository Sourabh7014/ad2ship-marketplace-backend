import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiProperty, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, User, UserStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { PrismaService } from '@/database/prisma.service';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import {
  ORDER_STATUS_LABEL,
  USER_STATUS_LABEL,
} from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { paginate } from '@/common/utils/paginate';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { EnumField, IntField, TextField } from '@/common/validation/fields';
import { AdminAuthModule } from '../auth/admin-auth.module';
import {
  ADMIN_PERMISSION,
  AdminAccess,
  AdminContext,
  adminContext,
} from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import { AdminAuditModule } from '../audit/audit.module';
import { AuditLogResource } from '../audit/audit.resource';

// -------------------------------------------------------------------- DTOs

/** ?q (phone, email or name) &status &page &limit */
export class CustomerListQueryDto {
  @TextField('Search text', 100, { optional: true })
  q?: string;

  @EnumField(UserStatus, 'Status', { optional: true })
  status?: UserStatus;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class BlockCustomerDto {
  /** Kept in the activity log (not shown in the app). */
  @TextField('Reason', 1000)
  reason!: string;
}

export class UnblockCustomerDto {
  @TextField('Note', 1000, { optional: true })
  reason?: string;
}

// ----------------------------------------------------------------- service

const customerCounts = {
  _count: {
    select: {
      orders: true,
      returnRequests: true,
      addresses: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.UserInclude;

type CustomerRow = Prisma.UserGetPayload<{ include: typeof customerCounts }>;

/**
 * Shoppers of the user app (permissions customer.read / customer.manage). Blocking logs the
 * customer out everywhere at once (the session rows are revoked) and stops new logins
 * (UserAuthService refuses BLOCKED accounts). Saved cards and UPI IDs are never shown here.
 */
@Injectable()
export class AdminCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(query: CustomerListQueryDto) {
    const where: Prisma.UserWhereInput = { status: query.status };
    if (query.q) {
      const q = query.q.trim();
      // Phones are stored as 10 digits: "+91 98765 43210" → "9876543210".
      const digits = q.replace(/\D/g, '');
      const phone = digits.length > 10 ? digits.slice(-10) : digits;
      where.OR = [
        ...(phone.length >= 3 ? [{ phone: { contains: phone } }] : []),
        { email: { contains: q.toLowerCase() } },
        { name: { contains: q, mode: 'insensitive' } },
      ];
    }
    return paginate<CustomerRow>(
      this.prisma.user,
      {
        where,
        include: customerCounts,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** Profile, addresses, recent orders, open sessions and the block / unblock history. */
  async detail(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        ...customerCounts,
        addresses: {
          where: { deletedAt: null },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        },
        orders: {
          orderBy: [{ createdAt: 'desc' }],
          take: 10,
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentMethod: true,
            paymentStatus: true,
            grandTotal: true,
            createdAt: true,
          },
        },
      },
    });
    if (!user) throw new AppError('CUSTOMER_NOT_FOUND');
    const [activeSessions, history] = await Promise.all([
      this.prisma.refreshToken.count({
        where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } },
      }),
      this.audit.forEntity('user', id),
    ]);
    return { ...user, activeSessions, history };
  }

  async block(admin: AdminContext, id: string, dto: BlockCustomerDto) {
    const user = await this.find(id);
    if (user.status === UserStatus.BLOCKED)
      throw new AppError('CUSTOMER_ALREADY_BLOCKED');
    const reason = dto.reason.trim();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id, status: user.status },
        data: { status: UserStatus.BLOCKED },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        admin,
        {
          action: 'CUSTOMER_BLOCKED',
          entityType: 'user',
          entityId: id,
          reason,
          changes: { from: user.status },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  async unblock(admin: AdminContext, id: string, dto: UnblockCustomerDto) {
    const user = await this.find(id);
    if (user.status !== UserStatus.BLOCKED)
      throw new AppError('CUSTOMER_NOT_BLOCKED');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id, status: UserStatus.BLOCKED },
        data: { status: UserStatus.ACTIVE },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await this.audit.record(
        admin,
        {
          action: 'CUSTOMER_UNBLOCKED',
          entityType: 'user',
          entityId: id,
          reason: dto.reason,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  private async find(id: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('CUSTOMER_NOT_FOUND');
    return user;
  }
}

// --------------------------------------------------------------- resources

export class AdminCustomerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string | null;

  @Expose()
  phone: string;

  @Expose()
  email: string | null;

  @Expose()
  gender: string | null;

  @ApiProperty({ enum: UserStatus })
  @Expose()
  status: UserStatus;

  @Expose()
  @Transform(({ obj }) => USER_STATUS_LABEL[obj.status as UserStatus])
  statusLabel: string;

  @Expose()
  phoneVerifiedAt: Date | null;

  @Expose()
  emailVerifiedAt: Date | null;

  @Expose()
  lastLoginAt: Date | null;

  /** Set when the customer closed the account (logging in again re-opens it). */
  @Expose()
  deletedAt: Date | null;

  @Expose()
  @Transform(({ obj }) => obj._count?.orders ?? 0)
  orderCount: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.returnRequests ?? 0)
  returnCount: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.addresses ?? 0)
  addressCount: number;

  @Expose()
  createdAt: Date;
}

export class AdminCustomerAddressResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  label: string;

  @Expose()
  name: string;

  @Expose()
  phone: string;

  @Expose()
  addressLine1: string;

  @Expose()
  addressLine2: string | null;

  @Expose()
  landmark: string | null;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  pincode: string;

  @Expose()
  isDefault: boolean;
}

/** GET customers/:id */
export class AdminCustomerDetailResource extends AdminCustomerResource {
  @Expose()
  alternatePhone: string | null;

  @Expose()
  dateOfBirth: Date | null;

  /** Logged-in devices right now. */
  @Expose()
  activeSessions: number;

  @Expose()
  @Type(() => AdminCustomerAddressResource)
  addresses: AdminCustomerAddressResource[];

  /** The 10 newest; all of them with GET /admin/orders?userId=. */
  @Expose()
  @Transform(({ obj }) =>
    ((obj.orders ?? []) as Record<string, unknown>[]).map((o) => ({
      ...o,
      statusLabel:
        ORDER_STATUS_LABEL[o.status as keyof typeof ORDER_STATUS_LABEL],
    })),
  )
  recentOrders: Record<string, unknown>[];

  /** Block / unblock history, newest first. */
  @Expose()
  @Type(() => AuditLogResource)
  history: AuditLogResource[];
}

// -------------------------------------------------------------- controller

/** Shoppers. Reading needs customer.read; block / unblock needs customer.manage. */
@ApiTags('Admin / Customers')
@Controller('customers')
export class AdminCustomersController {
  constructor(private readonly customers: AdminCustomersService) {}

  /** ?q &status &page &limit — `data.customers`. */
  @ApiOperation({ summary: 'Find customers' })
  @ApiResult(AdminCustomerResource, { page: 'customers' })
  @AdminAccess(ADMIN_PERMISSION.CUSTOMER_READ)
  @Get()
  @SuccessMessage('CUSTOMERS_LOADED')
  async list(@Query() query: CustomerListQueryDto) {
    const { data, meta } = await this.customers.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminCustomerResource.collection(data), meta, 'customers')
      .build();
  }

  @ApiOperation({ summary: 'Get a customer profile and recent orders' })
  @ApiResult(AdminCustomerDetailResource)
  @AdminAccess(ADMIN_PERMISSION.CUSTOMER_READ)
  @Get(':id')
  @SuccessMessage('CUSTOMER_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.customers.detail(parseId(id));
    return ResponseBuilder.success(AdminCustomerDetailResource.transform(row));
  }

  /** { reason } — logs the customer out of the app at once. */
  @ApiOperation({ summary: 'Block a customer and end their sessions' })
  @ApiResult(AdminCustomerDetailResource)
  @AdminAccess(ADMIN_PERMISSION.CUSTOMER_MANAGE)
  @Post(':id/block')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_CUSTOMER_BLOCKED')
  async block(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: BlockCustomerDto,
  ) {
    const row = await this.customers.block(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCustomerDetailResource.transform(row));
  }

  /** { reason? } */
  @ApiOperation({ summary: 'Unblock a customer' })
  @ApiResult(AdminCustomerDetailResource)
  @AdminAccess(ADMIN_PERMISSION.CUSTOMER_MANAGE)
  @Post(':id/unblock')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_CUSTOMER_UNBLOCKED')
  async unblock(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UnblockCustomerDto,
  ) {
    const row = await this.customers.unblock(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCustomerDetailResource.transform(row));
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminCustomersController],
  providers: [AdminCustomersService],
})
export class AdminCustomersModule {}
