import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { createOrganizationSchema, registerSchema } from '@battery-teardown/shared';

import { hashPassword } from '../auth/password.js';
import '../config/env.js';
import { prisma } from '../db/prisma.js';
import { logger } from '../observability/logger.js';
import {
  defaultAuditRepository,
  defaultAuthRepository,
  type AuditRepository,
  type AuthRepository,
} from '../repositories/authRepository.js';
import {
  defaultOrganizationRepository,
  type OrganizationRepository,
} from '../repositories/organizationRepository.js';

export interface BootstrapAdminInput {
  email: string;
  displayName: string;
  password: string;
  organizationName: string;
  organizationSlug: string;
  organizationDescription?: string | null;
  isDemoOrganization?: boolean;
}

export interface BootstrapAdminResult {
  userId: string;
  email: string;
  organizationId: string;
  organizationSlug: string;
  alreadyBootstrapped: boolean;
}

/**
 * Controlled first-administrator bootstrap.
 * Refuses to elevate or create a second admin if users already exist in the database.
 */
export async function bootstrapInitialAdmin(
  input: BootstrapAdminInput,
  deps: {
    authRepository?: AuthRepository;
    organizationRepository?: OrganizationRepository;
    auditRepository?: AuditRepository;
  } = {},
): Promise<BootstrapAdminResult> {
  const authRepository = deps.authRepository ?? defaultAuthRepository;
  const organizationRepository = deps.organizationRepository ?? defaultOrganizationRepository;
  const auditRepository = deps.auditRepository ?? defaultAuditRepository;

  // Reuse the same strict Zod validations used by registration and org creation
  const userParsed = registerSchema.parse({
    email: input.email,
    displayName: input.displayName,
    password: input.password,
  });

  const orgParsed = createOrganizationSchema.parse({
    name: input.organizationName,
    slug: input.organizationSlug,
    description:
      input.organizationDescription ??
      'Initial operational workspace created via controlled administrator bootstrap.',
    isDemo: input.isDemoOrganization ?? false,
  });

  const existingUsers = await authRepository.countUsers();
  if (existingUsers > 0) {
    throw new Error(
      'Bootstrap aborted: one or more user accounts already exist. Manage additional administrators via the Platform Admin / Organization Membership workflow.',
    );
  }

  const passwordHash = await hashPassword(userParsed.password);
  const now = new Date();

  // Create organization directly if using Prisma or via repository abstraction
  let organizationId: string;
  if (deps.authRepository && deps.organizationRepository) {
    // In-memory / injected repository path (used in tests)
    const defaultOrg = await authRepository.ensureDefaultOrganization();
    const created = await authRepository.createUserWithOrganizationMembership({
      email: userParsed.email,
      displayName: userParsed.displayName,
      passwordHash,
      isPlatformAdmin: true,
      organizationId: defaultOrg.id,
      roles: ['ADMINISTRATOR'],
    });
    const orgCreated = await organizationRepository.createOrganization({
      data: orgParsed,
      creatorUserId: created.user.id,
      now,
    });
    organizationId = orgCreated.organization.id;

    await auditRepository.record({
      organizationId,
      actorUserId: created.user.id,
      action: 'platform.admin_bootstrapped',
      resourceType: 'user',
      resourceId: created.user.id,
      metadata: { organizationSlug: orgParsed.slug },
    });

    return {
      userId: created.user.id,
      email: created.user.email,
      organizationId,
      organizationSlug: orgParsed.slug,
      alreadyBootstrapped: false,
    };
  }

  // Production PostgreSQL atomic bootstrap transaction
  const result = await prisma.$transaction(async (tx) => {
    const userCountInTx = await tx.user.count();
    if (userCountInTx > 0) {
      throw new Error('Bootstrap aborted: user accounts already exist.');
    }

    const userId = crypto.randomUUID();
    const orgId = crypto.randomUUID();

    await tx.user.create({
      data: {
        id: userId,
        email: userParsed.email,
        displayName: userParsed.displayName,
        passwordHash,
        isActive: true,
        isPlatformAdmin: true,
      },
    });

    const existingOrg = await tx.organization.findUnique({ where: { slug: orgParsed.slug } });
    const finalOrgId = existingOrg ? existingOrg.id : orgId;

    if (!existingOrg) {
      await tx.organization.create({
        data: {
          id: finalOrgId,
          name: orgParsed.name,
          slug: orgParsed.slug,
          description: orgParsed.description ?? null,
          status: 'ACTIVE',
          isDemo: orgParsed.isDemo,
          createdById: userId,
        },
      });
    }

    const membership = await tx.organizationMembership.create({
      data: {
        organizationId: finalOrgId,
        userId,
        status: 'ACTIVE',
        joinedAt: now,
      },
    });

    await tx.organizationMembershipRole.create({
      data: {
        membershipId: membership.id,
        role: 'ADMINISTRATOR',
        assignedBy: userId,
      },
    });

    await tx.auditLog.create({
      data: {
        organizationId: finalOrgId,
        actorUserId: userId,
        action: 'platform.admin_bootstrapped',
        resourceType: 'user',
        resourceId: userId,
        metadata: { organizationSlug: orgParsed.slug },
      },
    });

    return {
      userId,
      email: userParsed.email,
      organizationId: finalOrgId,
      organizationSlug: orgParsed.slug,
      alreadyBootstrapped: false,
    };
  });

  return result;
}

async function runCli(): Promise<void> {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const displayName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const organizationName = process.env.BOOTSTRAP_ORG_NAME?.trim() || 'Primary Operations';
  const organizationSlug = process.env.BOOTSTRAP_ORG_SLUG?.trim() || 'primary-operations';

  if (!email || !displayName || !password) {
    logger.error(
      'Missing required bootstrap environment variables: BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_PASSWORD.',
    );
    process.exitCode = 1;
    return;
  }

  try {
    const result = await bootstrapInitialAdmin({
      email,
      displayName,
      password,
      organizationName,
      organizationSlug,
    });
    logger.info('Initial Platform Administrator bootstrapped successfully.', {
      userId: result.userId,
      organizationId: result.organizationId,
      organizationSlug: result.organizationSlug,
    });
  } catch (err) {
    logger.error('Administrator bootstrap failed.', { error: err });
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void runCli();
}
