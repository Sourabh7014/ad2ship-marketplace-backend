import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  SellerAccountStatus,
  SellerOnboardingStatus,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { MessageResult } from '@/common/utils/response-builder';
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
} from './seller-principal';

const BCRYPT_ROUNDS = 12;
export const SELLER_OWNER_ROLE_CODE = 'OWNER';

/** A seller-panel login: the JWT and the member it was signed for (shaped by SellerAuthResource). */
export interface SellerSession {
  token: string;
  member: SellerMemberWithRelations;
}

/** Returns rows; the controller shapes them with ./auth.resource.ts. */
@Injectable()
export class SellerAuthService {
  private readonly logger = new Logger(SellerAuthService.name);
  /** Compared against when the email is unknown, so response time does not reveal which emails exist. */
  private readonly dummyHash = bcrypt.hashSync(randomUUID(), BCRYPT_ROUNDS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: SellerRegisterDto): Promise<SellerSession> {
    // email is lower-cased and phone normalised to 10 digits by the DTO.
    const { email, phone } = dto;
    const [existingUser, existingSeller, ownerRole] = await Promise.all([
      this.prisma.sellerUser.findFirst({
        where: { OR: [{ email }, { mobile: phone }] },
        select: { id: true },
      }),
      this.prisma.seller.findUnique({ where: { email }, select: { id: true } }),
      this.prisma.sellerRole.findUnique({
        where: { code: SELLER_OWNER_ROLE_CODE },
      }),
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
    const password = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const member = await this.prisma.$transaction(async (tx) => {
      const seller = await tx.seller.create({
        data: { legalName, displayName, slug, email, phone },
      });
      const owner = await tx.sellerUser.create({
        data: {
          sellerId: seller.id,
          roleId: ownerRole.id,
          isOwner: true,
          name: dto.name,
          email,
          mobile: phone,
          password,
        },
        include: sellerMemberInclude,
      });
      await tx.sellerOnboardingEvent.create({
        data: {
          sellerId: seller.id,
          eventType: 'REGISTERED',
          toStatus: SellerOnboardingStatus.DRAFT,
          actorId: owner.id,
          reason: 'Seller account created',
        },
      });
      return owner;
    });

    return { token: this.signToken(member), member };
  }

  async login(dto: SellerLoginDto): Promise<SellerSession> {
    const member = await this.prisma.sellerUser.findUnique({
      where: { email: dto.email },
      include: sellerMemberInclude,
    });

    const passwordOk = await bcrypt.compare(
      dto.password,
      member?.password ?? this.dummyHash,
    );
    if (!member || !passwordOk || member.softDelete || member.deletedAt)
      throw new AppError('INVALID_CREDENTIALS');
    if (member.status !== UserStatus.ACTIVE)
      throw new AppError('ACCOUNT_INACTIVE');
    if (member.seller.deletedAt) throw new AppError('SELLER_CLOSED');
    if (member.seller.accountStatus !== SellerAccountStatus.ACTIVE)
      throw new AppError('SELLER_SUSPENDED');

    await this.prisma.sellerUser.update({
      where: { id: member.id },
      data: { lastLogin: new Date() },
    });

    return { token: this.signToken(member), member };
  }

  /** The member row, plus the first GSTIN and category (shaped by SellerMeResource). */
  async getMe(memberId: string) {
    const member = await this.loadMember(memberId);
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
      ...member,
      gstin: gst?.gstin ?? null,
      category: category?.category.name ?? null,
    };
  }

  /**
   * name / phone → the logged-in seller user; displayName → the store.
   * The owner's phone also becomes the store contact number, and only the owner may change
   * the store email (login email never changes here).
   */
  async updateMe(memberId: string, dto: UpdateProfileDto) {
    const member = await this.loadMember(memberId);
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
    if (dto.phone && dto.phone !== member.mobile) {
      const taken = await this.prisma.sellerUser.findFirst({
        where: { mobile: dto.phone, id: { not: member.id } },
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
        await tx.sellerUser.update({
          where: { id: member.id },
          data: {
            ...(dto.name ? { name: dto.name } : {}),
            ...(dto.phone ? { mobile: dto.phone } : {}),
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
    return this.getMe(memberId);
  }

  async changePassword(
    memberId: string,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const member = await this.prisma.sellerUser.findUnique({
      where: { id: memberId },
    });
    if (!member) throw new AppError('SESSION_INVALID');
    if (!(await bcrypt.compare(dto.oldPassword, member.password))) {
      throw new AppError('WRONG_CURRENT_PASSWORD', { field: 'oldPassword' });
    }
    if (dto.oldPassword === dto.newPassword)
      throw new AppError('SAME_PASSWORD', { field: 'newPassword' });
    await this.prisma.sellerUser.update({
      where: { id: member.id },
      data: { password: await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS) },
    });
  }

  async checkOldPassword(
    memberId: string,
    dto: CheckOldPasswordDto,
  ): Promise<MessageResult<{ valid: boolean }>> {
    const member = await this.prisma.sellerUser.findUnique({
      where: { id: memberId },
    });
    const valid = member
      ? await bcrypt.compare(dto.password, member.password)
      : false;
    return {
      message: successText(
        valid ? 'PASSWORD_MATCHES' : 'PASSWORD_DOES_NOT_MATCH',
      ),
      data: { valid },
    };
  }

  // ---------------------------------------------------------------------------

  private async loadMember(
    memberId: string,
  ): Promise<SellerMemberWithRelations> {
    const member = await this.prisma.sellerUser.findUnique({
      where: { id: memberId },
      include: sellerMemberInclude,
    });
    if (!member) throw new AppError('SESSION_INVALID');
    return member;
  }

  private signToken(member: SellerMemberWithRelations): string {
    return this.jwtService.sign({
      sub: member.id,
      email: member.email,
      sellerId: member.sellerId,
      role: member.role.code,
    });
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
