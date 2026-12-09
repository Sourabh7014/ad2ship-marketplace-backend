import { Prisma } from '@prisma/client';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';

export const adminInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
} satisfies Prisma.AdminInclude;

export type AdminWithRole = Prisma.AdminGetPayload<{
  include: typeof adminInclude;
}>;

export function toAdminPrincipal(admin: AdminWithRole): AuthenticatedAdminUser {
  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role.code,
    // Kept as a list for the admin panel, which already reads `roles`.
    roles: [admin.role.code],
    permissions: admin.role.permissions.map((rp) => rp.permission.code),
  };
}
