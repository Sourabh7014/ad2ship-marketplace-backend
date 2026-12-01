import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  AccountType,
  SellerAccountStatus,
  SellerOnboardingStatus,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import {
  ONBOARDING_STATUS_CODE,
  sellerStatusCode,
} from '@/common/enums/legacy-status-codes';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import {
  BUSINESS_TYPE_LABEL,
  ONBOARDING_STATUS_LABEL,
} from '@/common/messages/labels';
import { SellerRegisterDto } from './dto/register.dto';
import { SellerLoginDto } from './dto/login.dto';
import {
  ChangePasswordDto,
  CheckOldPasswordDto,
} from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  sellerMemberInclude,
  SellerMemberWithRelations,
  toSellerPrincipal,
} from './seller-principal';

const BCRYPT_ROUNDS = 12;
export const SELLER_OWNER_ROLE_CODE = 'OWNER';

@Injectable()
export class SellerAuthService {
  private readonly logger = new Logger(SellerAuthService.name);
  /** Compared against when the email is unknown, so response time does not reveal which emails exist. */
  private readonly dummyHash = bcrypt.hashSync(randomUUID(), BCRYPT_ROUNDS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: SellerRegisterDto) {
    // email is lower-cased and phone normalised to 10 digits by the DTO.
    const { email, phone } = dto;
    const [existingUser, existingSeller, ownerRole] = await Promise.all([
      this.prisma.user.findFirst({
        where: { OR: [{ email }, { phone }] },
        select: { id: true },
      }),
      this.prisma.seller.findUnique({ where: { email }, select: { id: true } }),
      this.prisma.role.findUnique({ where: { code: SELLER_OWNER_ROLE_CODE } }),
    ]);
    if (existingUser || existingSeller) throw new AppError('ACCOUNT_EXISTS');
    if (!ownerRole) {
      this.logger.error(
        'Seller roles are not seeded — run `pnpm prisma db seed`',
      );
      throw new AppError('SIGNUP_UNAVAILABLE');
    }

    const displayName = dto.displayName || dto.name;
    const legalName = dto.legalName || dto.name;
    const slug = await this.uniqueSlug(displayName);
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const member = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          accountType: AccountType.SELLER,
          name: dto.name,
          email,
          phone,
          passwordHash,
        },
      });
      const seller = await tx.seller.create({
        data: { legalName, displayName, slug, email, phone },
      });
      await tx.sellerOnboardingEvent.create({
        data: {
          sellerId: seller.id,
          eventType: 'REGISTERED',
          toStatus: SellerOnboardingStatus.DRAFT,
          actorId: user.id,
          reason: 'Seller account created',
        },
      });
      return tx.sellerUser.create({
        data: {
          sellerId: seller.id,
          userId: user.id,
          roleId: ownerRole.id,
          isOwner: true,
        },
        include: sellerMemberInclude,
      });
    });

    return {
      status: true,
      message: successText('SELLER_REGISTERED'),
      auth_token: this.signToken(member),
      data: this.authPayload(member),
    };
  }

  async login(dto: SellerLoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { sellerUser: { include: sellerMemberInclude } },
    });

    const passwordOk = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? this.dummyHash,
    );
    if (!user || !passwordOk || user.deletedAt)
      throw new AppError('INVALID_CREDENTIALS');
    if (user.accountType !== AccountType.SELLER || !user.sellerUser)
      throw new AppError('NOT_A_SELLER_LOGIN');
    if (user.status !== UserStatus.ACTIVE || !user.sellerUser.isActive)
      throw new AppError('ACCOUNT_INACTIVE');

    const member = user.sellerUser;
    if (member.seller.deletedAt) throw new AppError('SELLER_CLOSED');
    if (member.seller.accountStatus !== SellerAccountStatus.ACTIVE)
      throw new AppError('SELLER_SUSPENDED');

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return {
      status: true,
      message: successText('LOGGED_IN'),
      auth_token: this.signToken(member),
      data: this.authPayload(member),
    };
  }

  async getMe(userId: string) {
    const member = await this.loadMember(userId);
    const principal = toSellerPrincipal(member);
    const [gst, category] = await Promise.all([
      this.prisma.sellerGstRegistration.findFirst({
        where: { sellerId: member.sellerId, gstin: { not: null } },
        orderBy: { createdAt: 'asc' },
        select: { gstin: true },
      }),
      this.prisma.sellerCategory.findFirst({
        where: { sellerId: member.sellerId },
        orderBy: { createdAt: 'asc' },
        select: { category: { select: { name: true } } },
      }),
    ]);
    return {
      id: principal.id,
      name: principal.name,
      email: principal.email,
      phone: principal.phone,
      role: 'seller',
      status: member.user.status === UserStatus.ACTIVE ? 0 : 1,
      sellerRole: principal.sellerRole,
      isOwner: principal.isOwner,
      permissions: principal.permissions,
      seller: {
        ...principal.seller,
        businessType: member.seller.businessType,
        businessTypeLabel: member.seller.businessType
          ? BUSINESS_TYPE_LABEL[member.seller.businessType]
          : null,
        pan: member.seller.pan,
        gstin: gst?.gstin ?? null,
        category: category?.category.name ?? null,
      },
    };
  }

  /**
   * name / phone → the logged-in user; displayName → the store.
   * The owner's phone also becomes the store contact number, and only the owner may change
   * the store email (login email never changes here).
   */
  async updateMe(userId: string, dto: UpdateProfileDto) {
    const member = await this.loadMember(userId);
    const storeEmail =
      dto.email && dto.email !== member.seller.email.toLowerCase()
        ? dto.email
        : undefined;
    if (storeEmail) {
      if (!member.isOwner)
        throw new AppError('STORE_CONTACT_OWNER_ONLY', { field: 'email' });
      const taken = await this.prisma.seller.findFirst({
        where: { email: storeEmail, id: { not: member.sellerId } },
        select: { id: true },
      });
      if (taken) throw new AppError('STORE_EMAIL_IN_USE', { field: 'email' });
    }
    if (dto.phone && dto.phone !== member.user.phone) {
      const taken = await this.prisma.user.findFirst({
        where: { phone: dto.phone, id: { not: member.userId } },
        select: { id: true },
      });
      if (taken)
        throw new AppError('DUPLICATE_VALUE', {
          params: { field: 'mobile number' },
          field: 'phone',
        });
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.name || dto.phone) {
        await tx.user.update({
          where: { id: member.userId },
          data: {
            ...(dto.name ? { name: dto.name } : {}),
            ...(dto.phone ? { phone: dto.phone } : {}),
          },
        });
      }
      const storePhone = member.isOwner ? dto.phone : undefined;
      if (dto.displayName || storePhone || storeEmail) {
        await tx.seller.update({
          where: { id: member.sellerId },
          data: {
            ...(dto.displayName ? { displayName: dto.displayName } : {}),
            ...(storePhone ? { phone: storePhone } : {}),
            ...(storeEmail ? { email: storeEmail } : {}),
          },
        });
      }
    });
    return this.getMe(userId);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: BigInt(userId) },
    });
    if (!user) throw new AppError('SESSION_INVALID');
    if (!(await bcrypt.compare(dto.oldPassword, user.passwordHash))) {
      throw new AppError('WRONG_CURRENT_PASSWORD', { field: 'oldPassword' });
    }
    if (dto.oldPassword === dto.newPassword)
      throw new AppError('SAME_PASSWORD', { field: 'newPassword' });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS) },
    });
    return null;
  }

  async checkOldPassword(userId: string, dto: CheckOldPasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: BigInt(userId) },
    });
    const valid = user
      ? await bcrypt.compare(dto.password, user.passwordHash)
      : false;
    return {
      message: successText(
        valid ? 'PASSWORD_MATCHES' : 'PASSWORD_DOES_NOT_MATCH',
      ),
      data: { valid },
    };
  }

  // ---------------------------------------------------------------------------

  private async loadMember(userId: string): Promise<SellerMemberWithRelations> {
    const member = await this.prisma.sellerUser.findUnique({
      where: { userId: BigInt(userId) },
      include: sellerMemberInclude,
    });
    if (!member) throw new AppError('SESSION_INVALID');
    return member;
  }

  private signToken(member: SellerMemberWithRelations): string {
    return this.jwtService.sign({
      sub: member.userId.toString(),
      email: member.user.email,
      sellerId: member.sellerId.toString(),
      role: member.role.code,
    });
  }

  private authPayload(member: SellerMemberWithRelations) {
    const { user, seller } = member;
    return {
      user: {
        id: user.id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        sellerRole: member.role.code,
      },
      seller: {
        id: seller.id.toString(),
        legalName: seller.legalName,
        displayName: seller.displayName,
        slug: seller.slug,
        status: sellerStatusCode(seller.accountStatus),
        onboardingStatus: ONBOARDING_STATUS_CODE[seller.onboardingStatus],
        onboardingStatusKey: seller.onboardingStatus,
        onboardingStatusLabel: ONBOARDING_STATUS_LABEL[seller.onboardingStatus],
      },
    };
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 120) || 'seller';
    let slug = base;
    for (
      let i = 1;
      await this.prisma.seller.findUnique({
        where: { slug },
        select: { id: true },
      });
      i++
    ) {
      slug = `${base}-${i}`;
    }
    return slug;
  }
}
