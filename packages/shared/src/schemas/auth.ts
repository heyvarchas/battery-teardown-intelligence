import { z } from 'zod';

export const ROLES = [
  'ADMINISTRATOR',
  'AUTHOR',
  'REVIEWER',
  'SUPERVISOR',
  'SAFETY_OFFICER',
  'TECHNICIAN',
] as const;

export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  ADMINISTRATOR: 'Administrator',
  AUTHOR: 'Author',
  REVIEWER: 'Reviewer',
  SUPERVISOR: 'Supervisor',
  SAFETY_OFFICER: 'Safety Officer',
  TECHNICIAN: 'Technician',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMINISTRATOR: 'Manage users, role assignments, and platform-wide administration.',
  AUTHOR: 'Create and edit draft teardown procedures and battery catalogue entries.',
  REVIEWER: 'Review, approve, or reject submitted procedures authored by others.',
  SUPERVISOR: 'Manage operational teardown sessions, incidents, and catalogue entries.',
  SAFETY_OFFICER: 'Manage safety-related reviews, safety permissions, and incident oversight.',
  TECHNICIAN:
    'Access approved procedures, view the battery catalogue, and execute permitted workflows.',
};

export const PERMISSIONS = [
  'users:manage',
  'audit:read',
  'batteries:read',
  'batteries:write',
  'procedures:read_approved',
  'procedures:read_all',
  'procedures:draft_write',
  'procedures:review',
  'procedures:archive',
  'sessions:manage',
  'sessions:execute',
  'incidents:report',
  'incidents:manage',
  'safety:manage',
  'analytics:read',
] as const;

export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMINISTRATOR: [
    'users:manage',
    'audit:read',
    'batteries:read',
    'batteries:write',
    'procedures:read_approved',
    'procedures:read_all',
    'procedures:archive',
    'sessions:manage',
    'sessions:execute',
    'incidents:report',
    'incidents:manage',
    'safety:manage',
    'analytics:read',
  ],
  AUTHOR: [
    'batteries:read',
    'batteries:write',
    'procedures:read_approved',
    'procedures:read_all',
    'procedures:draft_write',
    'procedures:archive',
  ],
  REVIEWER: [
    'batteries:read',
    'procedures:read_approved',
    'procedures:read_all',
    'procedures:review',
  ],
  SUPERVISOR: [
    'audit:read',
    'batteries:read',
    'batteries:write',
    'procedures:read_approved',
    'procedures:read_all',
    'procedures:archive',
    'sessions:manage',
    'sessions:execute',
    'incidents:report',
    'incidents:manage',
    'analytics:read',
  ],
  SAFETY_OFFICER: [
    'audit:read',
    'batteries:read',
    'batteries:write',
    'procedures:read_approved',
    'procedures:read_all',
    'procedures:review',
    'procedures:archive',
    'incidents:report',
    'incidents:manage',
    'safety:manage',
    'analytics:read',
  ],
  TECHNICIAN: [
    'batteries:read',
    'procedures:read_approved',
    'sessions:execute',
    'incidents:report',
  ],
};

export function getEffectivePermissions(roles: readonly Role[]): Permission[] {
  const unique = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) {
      unique.add(permission);
    }
  }
  return Array.from(unique);
}

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}

/**
 * Enforces separation of duties: a user can never approve or reject a procedure they authored,
 * even if they hold Reviewer, Safety Officer, or Administrator roles alongside Author.
 */
export function canReviewProcedure(
  actingUserId: string,
  actingRoles: readonly Role[],
  authorUserId: string,
): boolean {
  if (actingUserId === authorUserId) {
    return false;
  }
  return hasPermission(actingRoles, 'procedures:review');
}

export const publicUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string().min(1).max(120),
  isActive: z.boolean(),
  isPlatformAdmin: z.boolean().default(false),
  roles: z.array(roleSchema),
  permissions: z.array(permissionSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const registerSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required.' })
      .trim()
      .toLowerCase()
      .email('Enter a valid email address.')
      .max(255, 'Email must be at most 255 characters.'),
    displayName: z
      .string({ required_error: 'Display name is required.' })
      .trim()
      .min(2, 'Display name must be at least 2 characters.')
      .max(120, 'Display name must be at most 120 characters.'),
    password: z
      .string({ required_error: 'Password is required.' })
      .min(12, 'Password must be at least 12 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    invitationToken: z.string().trim().min(16).max(256).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required.' })
      .trim()
      .toLowerCase()
      .email('Enter a valid email address.'),
    password: z
      .string({ required_error: 'Password is required.' })
      .min(1, 'Password is required.')
      .max(128, 'Password must be at most 128 characters.'),
  })
  .strict();

export const sessionOrganizationContextSchema = z.object({
  membershipId: z.string().uuid(),
  organizationId: z.string().uuid(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  organizationStatus: z.enum(['ACTIVE', 'SUSPENDED']),
  isDemo: z.boolean(),
  membershipStatus: z.enum(['ACTIVE', 'INVITED', 'SUSPENDED']),
  roles: z.array(roleSchema),
  permissions: z.array(permissionSchema),
  joinedAt: z.string().datetime().nullable(),
});

export const authSessionResponseSchema = z.object({
  user: publicUserSchema,
  expiresAt: z.string().datetime(),
  activeOrganization: sessionOrganizationContextSchema.nullable().optional(),
  memberships: z.array(sessionOrganizationContextSchema).optional(),
});

export const userIdParamSchema = z.object({
  id: z.string().uuid('User ID must be a valid UUID.'),
});

export const updateUserRolesSchema = z
  .object({
    roles: z
      .array(roleSchema)
      .min(1, 'At least one role must be assigned.')
      .transform((roles) => Array.from(new Set(roles))),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const userListResponseSchema = z.object({
  items: z.array(publicUserSchema),
  total: z.number().int().nonnegative(),
});

export const auditLogEntrySchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid().nullable().optional(),
  actorUserId: z.string().uuid().nullable(),
  actorEmail: z.string().email().nullable(),
  actorDisplayName: z.string().nullable(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
  createdAt: z.string().datetime(),
});

export const auditLogListResponseSchema = z.object({
  items: z.array(auditLogEntrySchema),
  total: z.number().int().nonnegative(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;
export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterData = z.output<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type LoginData = z.output<typeof loginSchema>;
export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>;
export type UpdateUserRolesInput = z.input<typeof updateUserRolesSchema>;
export type UpdateUserRolesData = z.output<typeof updateUserRolesSchema>;
export type UpdateUserStatusInput = z.input<typeof updateUserStatusSchema>;
export type UserListResponse = z.infer<typeof userListResponseSchema>;
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;
export type AuditLogListResponse = z.infer<typeof auditLogListResponseSchema>;
