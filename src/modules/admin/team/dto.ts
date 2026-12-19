import { UserStatus } from '@prisma/client';
import {
  CodeField,
  EmailField,
  EnumField,
  IdField,
  IntField,
  MobileField,
  TextField,
  TextListField,
} from '@/common/validation/fields';

/** ?q (name, email or mobile) &status &roleId &page &limit */
export class AdminListQueryDto {
  @TextField('Search text', 100, { optional: true })
  q?: string;

  @EnumField(UserStatus, 'Status', { optional: true })
  status?: UserStatus;

  @IdField('Role', { optional: true })
  roleId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** The new admin logs in with an OTP sent to this email address or mobile number. */
export class CreateAdminDto {
  @TextField('Name', 120, { min: 2 })
  name!: string;

  @EmailField()
  email!: string;

  @MobileField('Mobile number', { optional: true })
  mobile?: string;

  @IdField('Role')
  roleId!: string;
}

/** Only the fields sent are changed. A new email / mobile has to be verified again at login. */
export class UpdateAdminDto {
  @TextField('Name', 120, { optional: true, min: 2 })
  name?: string;

  @EmailField('Email address', { optional: true })
  email?: string;

  /** null removes it. */
  @MobileField('Mobile number', { optional: true })
  mobile?: string | null;

  @IdField('Role', { optional: true })
  roleId?: string;
}

export class AdminStatusReasonDto {
  @TextField('Reason', 500, { optional: true })
  reason?: string;
}

export class CreateRoleDto {
  /** e.g. SUPPORT_AGENT. Cannot be changed later. */
  @CodeField('Role code', 60)
  code!: string;

  @TextField('Role name', 120)
  name!: string;

  @TextField('Description', 500, { optional: true })
  description?: string;

  /** Permission codes from GET /admin/permissions. */
  @TextListField('Permissions', 'Permission', 100, 80)
  permissions!: string[];
}

/** Built-in roles cannot be changed. Only the fields sent are changed. */
export class UpdateRoleDto {
  @TextField('Role name', 120, { optional: true })
  name?: string;

  /** null clears it. */
  @TextField('Description', 500, { optional: true })
  description?: string | null;

  /** The full new list. */
  @TextListField('Permissions', 'Permission', 100, 80, { optional: true })
  permissions?: string[];
}
