import { Injectable } from '@nestjs/common';
import {
  CatalogStatus,
  HomeActionType,
  HomePlatform,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { AppError, FieldError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { ActionInput, actionProblems } from '@/modules/homepage/actions';
import { HomeLinkService } from '@/modules/homepage/home-link.service';

/** Ids an admin chose, by the field they were sent in. */
export interface HomeRefs {
  imageId?: string | null;
  mobileImageId?: string | null;
  bannerId?: string | null;
  productId?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  sellerId?: string | null;
  collectionId?: string | null;
  campaignId?: string | null;
  tabId?: string | null;
  action?: ActionInput | null;
}

/** 400 with one message per field, like DTO validation. Does nothing without problems. */
export function refuse(problems: FieldError[]): void {
  if (!problems.length) return;
  throw new AppError('VALIDATION_FAILED', {
    params: { summary: problems.map((p) => p.message).join(' ') },
    errors: problems,
  });
}

/** Checks that what an admin links to exists and that shoppers can see it. */
@Injectable()
export class HomeRefsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly links: HomeLinkService,
  ) {}

  /** Refuses with the field of every reference that cannot be used. */
  async check(refs: HomeRefs, platform?: HomePlatform): Promise<void> {
    const problems: FieldError[] = [];
    const want = async (
      field: keyof HomeRefs,
      found: (id: string) => Promise<unknown>,
      message: string,
    ) => {
      const id = refs[field];
      if (typeof id === 'string' && !(await found(id)))
        problems.push({ field, message });
    };
    const select = { id: true } as const;
    const { prisma } = this;
    const image = (id: string) =>
      prisma.mediaAsset.findUnique({ where: { id }, select });

    await Promise.all([
      want('imageId', image, 'This image was not found. Upload it again.'),
      want(
        'mobileImageId',
        image,
        'This image was not found. Upload it again.',
      ),
      want(
        'bannerId',
        (id) => prisma.banner.findFirst({ where: { id, platform }, select }),
        'Choose a banner made for this homepage.',
      ),
      want(
        'productId',
        (id) =>
          prisma.catalogProduct.findFirst({
            where: { id, deletedAt: null, catalogStatus: CatalogStatus.ACTIVE },
            select,
          }),
        'Choose a product that is on sale.',
      ),
      want(
        'categoryId',
        async (id) => (await this.links.categories()).get(id),
        'Choose a category that is on.',
      ),
      want(
        'brandId',
        (id) =>
          prisma.brand.findFirst({ where: { id, isActive: true }, select }),
        'Choose a brand that is on.',
      ),
      want(
        'sellerId',
        (id) =>
          prisma.seller.findFirst({
            where: {
              id,
              deletedAt: null,
              accountStatus: SellerAccountStatus.ACTIVE,
              onboardingStatus: SellerOnboardingStatus.APPROVED,
            },
            select,
          }),
        'Choose an approved, active seller.',
      ),
      want(
        'collectionId',
        (id) => prisma.collection.findUnique({ where: { id }, select }),
        'This collection was not found.',
      ),
      want(
        'campaignId',
        (id) => prisma.campaign.findUnique({ where: { id }, select }),
        'This campaign was not found.',
      ),
      want(
        'tabId',
        (id) => prisma.homeTab.findUnique({ where: { id }, select }),
        'This tab was not found.',
      ),
    ]);
    if (refs.action) problems.push(...(await this.actionProblems(refs.action)));
    refuse(problems);
  }

  private async actionProblems(action: ActionInput): Promise<FieldError[]> {
    const problems = actionProblems(action);
    // A section link can point at a section that is added later; publishing checks it.
    if (problems.length || action.type === HomeActionType.HOME_SECTION)
      return problems;
    const tree = await this.links.categories();
    const targets = await this.links.load([action], tree);
    if (!targets.works(action, new Set()))
      problems.push({
        field: 'action.targetId',
        message: 'The link opens something that is off or no longer exists.',
      });
    const { categoryId } = action.filters ?? {};
    if (categoryId && !tree.get(categoryId))
      problems.push({
        field: 'action.filters.categoryId',
        message: 'Choose a category that is on.',
      });
    return problems;
  }
}

/** The database refused because the same thing was created at the same moment. */
export const isDuplicate = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** The database refused to delete a row something still points at. */
export const isReferenced = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003';
