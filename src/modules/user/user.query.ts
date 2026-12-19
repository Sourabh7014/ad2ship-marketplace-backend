import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';

/**
 * A user's own users row as profile responses show it (UserProfileResource):
 * not deleted, with the number of saved addresses.
 */
export async function findUserProfile(prisma: PrismaService, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    include: {
      _count: { select: { addresses: { where: { deletedAt: null } } } },
    },
  });
  if (!user) throw new AppError('SESSION_INVALID');
  return user;
}
