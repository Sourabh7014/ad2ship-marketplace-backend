import { Prisma, RoleScope } from '@prisma/client';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';

export const adminUserInclude = {
  platformRoles: {
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
    },
  },
} satisfies Prisma.UserInclude;

export type AdminUserWithRoles = Prisma.UserGetPayload<{
  include: typeof adminUserInclude;
}>;

export function toAdminPrincipal(
  user: AdminUserWithRoles,
): AuthenticatedAdminUser {
  const roles = user.platformRoles
    .map((ur) => ur.role)
    .filter((r) => r.scope === RoleScope.PLATFORM);
  return {
    id: user.id.toString(),
    name: user.name,
    email: user.email,
    roles: roles.map((r) => r.code),
    permissions: [
      ...new Set(
        roles.flatMap((r) => r.permissions.map((rp) => rp.permission.code)),
      ),
    ],
  };
}
