import { z } from 'zod';

import { permissionSchema, roleSchema } from './auth.js';
import { actorSummarySchema } from './procedure.js';

export const DEFAULT_DEMO_ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
export const DEFAULT_DEMO_ORGANIZATION_NAME = 'VoltWorks Battery Operations';
export const DEFAULT_DEMO_ORGANIZATION_SLUG = 'voltworks-demo';
export const DEFAULT_DEMO_ORGANIZATION_DESCRIPTION =
  'Synthetic DEMO workspace for VoltWorks Battery Operations (battery refurbishment and recycling, Bengaluru, India). Contains synthetic demonstration records only.';
export const LEGACY_DEMO_ORGANIZATION_SLUG = 'demo-workspace';

export const ORGANIZATION_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export const organizationStatusSchema = z.enum(ORGANIZATION_STATUSES);
export type OrganizationStatus = z.infer<typeof organizationStatusSchema>;

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'INVITED', 'SUSPENDED'] as const;
export const membershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);
export type MembershipStatus = z.infer<typeof membershipStatusSchema>;

export const INVITATION_STATUSES = ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'] as const;
export const invitationStatusSchema = z.enum(INVITATION_STATUSES);
export type InvitationStatus = z.infer<typeof invitationStatusSchema>;

function optionalNullableTrimmed(maxLength: number, label: string) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLength, {
      message: `${label} must be at most ${maxLength} characters.`,
    });
}

export const organizationSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  status: organizationStatusSchema,
  isDemo: z.boolean(),
  memberCount: z.number().int().nonnegative(),
  suspendedAt: z.string().datetime().nullable(),
  suspensionReason: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const userOrganizationMembershipSchema = z.object({
  membershipId: z.string().uuid(),
  organizationId: z.string().uuid(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  organizationStatus: organizationStatusSchema,
  isDemo: z.boolean(),
  membershipStatus: membershipStatusSchema,
  roles: z.array(roleSchema),
  permissions: z.array(permissionSchema),
  joinedAt: z.string().datetime().nullable(),
});

export const organizationMemberSchema = z.object({
  membershipId: z.string().uuid(),
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  isActive: z.boolean(),
  isPlatformAdmin: z.boolean(),
  membershipStatus: membershipStatusSchema,
  roles: z.array(roleSchema),
  permissions: z.array(permissionSchema),
  joinedAt: z.string().datetime().nullable(),
  invitedBy: actorSummarySchema.nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const organizationInvitationSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  organizationName: z.string(),
  email: z.string().email(),
  roles: z.array(roleSchema),
  status: invitationStatusSchema,
  expiresAt: z.string().datetime(),
  acceptedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  invitedBy: actorSummarySchema,
  createdAt: z.string().datetime(),
});

export const createInvitationResponseSchema = z.object({
  invitation: organizationInvitationSchema,
  invitationToken: z.string().min(16),
});

export const organizationListResponseSchema = z.object({
  items: z.array(userOrganizationMembershipSchema),
  total: z.number().int().nonnegative(),
});

export const platformOrganizationListResponseSchema = z.object({
  items: z.array(organizationSummarySchema),
  total: z.number().int().nonnegative(),
});

export const organizationMembersResponseSchema = z.object({
  items: z.array(organizationMemberSchema),
  total: z.number().int().nonnegative(),
});

export const organizationInvitationsResponseSchema = z.object({
  items: z.array(organizationInvitationSchema),
  total: z.number().int().nonnegative(),
});

export const createOrganizationSchema = z
  .object({
    name: z
      .string({ required_error: 'Organization name is required.' })
      .trim()
      .min(2, 'Organization name must be at least 2 characters.')
      .max(160, 'Organization name must be at most 160 characters.'),
    slug: z
      .string({ required_error: 'Organization slug is required.' })
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])?$/,
        'Slug must be 2-80 lowercase letters, digits, or hyphens.',
      ),
    description: optionalNullableTrimmed(2000, 'Description'),
    isDemo: z.boolean().optional().default(false),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters.')
      .max(160, 'Organization name must be at most 160 characters.')
      .optional(),
    description: optionalNullableTrimmed(2000, 'Description'),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'Provide at least one field to update.',
  });

export const switchOrganizationSchema = z
  .object({
    organizationId: z.string().uuid('Organization ID must be a valid UUID.'),
  })
  .strict();

export const createOrganizationInvitationSchema = z
  .object({
    email: z
      .string({ required_error: 'Invitee email is required.' })
      .trim()
      .toLowerCase()
      .email('Enter a valid email address.')
      .max(255),
    roles: z
      .array(roleSchema)
      .min(1, 'Assign at least one organization role.')
      .transform((roles) => Array.from(new Set(roles))),
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(72),
  })
  .strict();

export const acceptOrganizationInvitationSchema = z
  .object({
    token: z
      .string({ required_error: 'Invitation token is required.' })
      .trim()
      .min(16, 'Invalid invitation token.')
      .max(256, 'Invalid invitation token.'),
  })
  .strict();

export const updateMemberStatusSchema = z
  .object({
    status: z.enum(['ACTIVE', 'SUSPENDED']),
  })
  .strict();

export const suspendOrganizationSchema = z
  .object({
    reason: z
      .string({ required_error: 'Suspension reason is required.' })
      .trim()
      .min(5, 'Suspension reason must be at least 5 characters.')
      .max(1000, 'Suspension reason must be at most 1000 characters.'),
  })
  .strict();

export const platformAddOrganizationMemberSchema = z
  .object({
    userId: z.string().uuid('User ID must be a valid UUID.').optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Enter a valid email address.')
      .max(255)
      .optional(),
    roles: z
      .array(roleSchema)
      .min(1, 'Assign at least one organization role.')
      .transform((roles) => Array.from(new Set(roles))),
  })
  .strict()
  .refine((data) => Boolean(data.userId || data.email), {
    message: 'Provide either a userId or an email address for the existing user.',
    path: ['email'],
  });

export const platformAddOrganizationMemberResponseSchema = z.object({
  membership: userOrganizationMembershipSchema,
  organization: organizationSummarySchema,
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    displayName: z.string(),
  }),
});

export const organizationIdParamSchema = z.object({
  id: z.string().uuid('Organization ID must be a valid UUID.'),
});

export const memberUserIdParamSchema = z.object({
  userId: z.string().uuid('Member user ID must be a valid UUID.'),
});

export const invitationIdParamSchema = z.object({
  invitationId: z.string().uuid('Invitation ID must be a valid UUID.'),
});

export type OrganizationSummary = z.infer<typeof organizationSummarySchema>;
export type UserOrganizationMembership = z.infer<typeof userOrganizationMembershipSchema>;
export type OrganizationMember = z.infer<typeof organizationMemberSchema>;
export type OrganizationInvitation = z.infer<typeof organizationInvitationSchema>;
export type CreateInvitationResponse = z.infer<typeof createInvitationResponseSchema>;
export type OrganizationListResponse = z.infer<typeof organizationListResponseSchema>;
export type PlatformOrganizationListResponse = z.infer<
  typeof platformOrganizationListResponseSchema
>;
export type OrganizationMembersResponse = z.infer<typeof organizationMembersResponseSchema>;
export type OrganizationInvitationsResponse = z.infer<typeof organizationInvitationsResponseSchema>;
export type CreateOrganizationInput = z.input<typeof createOrganizationSchema>;
export type CreateOrganizationData = z.output<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.input<typeof updateOrganizationSchema>;
export type UpdateOrganizationData = z.output<typeof updateOrganizationSchema>;
export type CreateOrganizationInvitationInput = z.input<typeof createOrganizationInvitationSchema>;
export type CreateOrganizationInvitationData = z.output<typeof createOrganizationInvitationSchema>;
export type PlatformAddOrganizationMemberInput = z.input<
  typeof platformAddOrganizationMemberSchema
>;
export type PlatformAddOrganizationMemberData = z.output<
  typeof platformAddOrganizationMemberSchema
>;
export type PlatformAddOrganizationMemberResponse = z.infer<
  typeof platformAddOrganizationMemberResponseSchema
>;
