import { pathToFileURL } from 'node:url';

import {
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  registerSchema,
  type Role,
} from '@battery-teardown/shared';

import { hashPassword } from '../auth/password.js';
import '../config/env.js';
import { prisma } from '../db/prisma.js';
import { logger } from '../observability/logger.js';

export interface InteractiveDemoUserSpec {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  passwordEnvVar: string;
}

/**
 * Dedicated interactive DEMO identities for live multi-role demonstrations in
 * VoltWorks Battery Operations (voltworks-demo).
 *
 * - Strictly separate from the 7 login-disabled seed identities (22222222-...2201..2207)
 *   so seeded D1–D6 audit trails and ownership records remain untouched.
 * - Strictly scoped to voltworks-demo with exactly one organization-scoped role each.
 * - Never granted Platform Administrator privileges (isPlatformAdmin = false).
 * - Zero hardcoded passwords: every account requires an independently configured
 *   strong password via its dedicated environment variable.
 */
export const INTERACTIVE_DEMO_USERS: readonly InteractiveDemoUserSpec[] = [
  {
    id: '22222222-2222-4222-8222-222222222301',
    email: 'interactive.admin@voltworks-demo.example',
    displayName: 'DEMO Interactive Administrator -- VoltWorks',
    role: 'ADMINISTRATOR',
    passwordEnvVar: 'DEMO_ADMIN_PASSWORD',
  },
  {
    id: '22222222-2222-4222-8222-222222222302',
    email: 'interactive.supervisor@voltworks-demo.example',
    displayName: 'DEMO Interactive Supervisor -- VoltWorks',
    role: 'SUPERVISOR',
    passwordEnvVar: 'DEMO_SUPERVISOR_PASSWORD',
  },
  {
    id: '22222222-2222-4222-8222-222222222303',
    email: 'interactive.author@voltworks-demo.example',
    displayName: 'DEMO Interactive Author -- VoltWorks',
    role: 'AUTHOR',
    passwordEnvVar: 'DEMO_AUTHOR_PASSWORD',
  },
  {
    id: '22222222-2222-4222-8222-222222222304',
    email: 'interactive.reviewer@voltworks-demo.example',
    displayName: 'DEMO Interactive Reviewer -- VoltWorks',
    role: 'REVIEWER',
    passwordEnvVar: 'DEMO_REVIEWER_PASSWORD',
  },
  {
    id: '22222222-2222-4222-8222-222222222305',
    email: 'interactive.technician@voltworks-demo.example',
    displayName: 'DEMO Interactive Technician -- VoltWorks',
    role: 'TECHNICIAN',
    passwordEnvVar: 'DEMO_TECHNICIAN_PASSWORD',
  },
  {
    id: '22222222-2222-4222-8222-222222222306',
    email: 'interactive.safety@voltworks-demo.example',
    displayName: 'DEMO Interactive Safety Officer -- VoltWorks',
    role: 'SAFETY_OFFICER',
    passwordEnvVar: 'DEMO_SAFETY_OFFICER_PASSWORD',
  },
];

const WEAK_PASSWORD_FRAGMENTS = [
  'password',
  'changeme',
  'replace_with',
  'placeholder',
  '123456',
  'qwerty',
  'admin123',
  'voltworks',
  'demo123',
];

export interface DemoBootstrapOptions {
  enabled: boolean;
  nodeEnv: string;
  demoEnvironmentMode?: boolean;
  organizationSlug?: string;
  rotatePasswords?: boolean;
  disableAccounts?: boolean;
  passwordsByEnvVar?: Record<string, string | undefined>;
}

export interface ProvisionedDemoUserReport {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  action: 'CREATED' | 'UPDATED' | 'PRESERVED' | 'DISABLED';
}

export interface DemoBootstrapResult {
  organizationId: string;
  organizationSlug: string;
  mode: 'PROVISION' | 'DISABLE';
  users: ProvisionedDemoUserReport[];
}

export interface DemoBootstrapPrismaClient {
  organization: {
    findUnique(args: { where: { slug: string } }): Promise<{
      id: string;
      name: string;
      slug: string;
      status: 'ACTIVE' | 'SUSPENDED';
      isDemo: boolean;
    } | null>;
  };
  user: {
    findUnique(args: {
      where: { id: string } | { email: string };
      include: {
        memberships: {
          include: {
            organization: { select: { isDemo: true } };
            roles: { select: { role: true } };
          };
        };
      };
    }): Promise<{
      id: string;
      email: string;
      displayName: string;
      isActive: boolean;
      isPlatformAdmin: boolean;
      memberships: Array<{
        id: string;
        organizationId: string;
        status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
        organization: { isDemo: boolean };
        roles: Array<{ role: Role }>;
      }>;
    } | null>;
    create(args: {
      data: {
        id: string;
        email: string;
        displayName: string;
        passwordHash: string;
        isActive: boolean;
        isPlatformAdmin: boolean;
        memberships: {
          create: {
            organizationId: string;
            status: 'ACTIVE';
            joinedAt: Date;
            roles: { create: { role: Role } };
          };
        };
      };
    }): Promise<{ id: string; email: string; displayName: string }>;
    update(args: {
      where: { id: string };
      data: { isActive?: boolean; passwordHash?: string };
    }): Promise<{ id: string }>;
  };
  session: {
    updateMany(args: {
      where: { userId: string; revokedAt: null };
      data: { revokedAt: Date };
    }): Promise<{ count: number }>;
  };
  auditLog: {
    create(args: {
      data: {
        organizationId: string;
        actorUserId: string | null;
        action: string;
        resourceType: string;
        resourceId: string;
        metadata: Record<string, unknown>;
      };
    }): Promise<unknown>;
  };
}

function validateStrongDemoPassword(envVar: string, password: string | undefined): string {
  if (!password || password.trim().length === 0) {
    throw new Error(
      `Missing required password environment variable "${envVar}". Provide an independent strong password (>= 12 characters with upper, lower, digit, and symbol).`,
    );
  }

  registerSchema.shape.password.parse(password);

  if (password.length < 12) {
    throw new Error(`Password in "${envVar}" must be at least 12 characters long.`);
  }

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  if (!hasLower || !hasUpper || !hasDigit || !hasSymbol) {
    throw new Error(
      `Password in "${envVar}" must contain uppercase, lowercase, numeric, and symbol characters.`,
    );
  }

  const lower = password.toLowerCase();
  if (WEAK_PASSWORD_FRAGMENTS.some((frag) => lower.includes(frag))) {
    throw new Error(
      `Password in "${envVar}" contains a disallowed weak or predictable pattern. Choose a unique, high-entropy password.`,
    );
  }

  return password;
}

export async function bootstrapInteractiveDemoUsers(
  options: DemoBootstrapOptions,
  client: DemoBootstrapPrismaClient = prisma as unknown as DemoBootstrapPrismaClient,
): Promise<DemoBootstrapResult> {
  if (!options.enabled) {
    throw new Error(
      'Demo user bootstrap is disabled by default. Set DEMO_BOOTSTRAP_ENABLED=true in an explicitly enabled demo environment to run.',
    );
  }

  const normalizedEnv = options.nodeEnv.trim().toLowerCase();
  if (normalizedEnv === 'production' && !options.demoEnvironmentMode) {
    throw new Error(
      'Demo user bootstrap is blocked in production environments. Set DEMO_ENVIRONMENT_MODE=true only on a dedicated synthetic demo deployment.',
    );
  }

  const targetSlug = (options.organizationSlug ?? DEFAULT_DEMO_ORGANIZATION_SLUG).trim();
  if (targetSlug !== DEFAULT_DEMO_ORGANIZATION_SLUG) {
    throw new Error(
      `Demo user bootstrap is restricted exclusively to "${DEFAULT_DEMO_ORGANIZATION_SLUG}" (received "${targetSlug}").`,
    );
  }

  const org = await client.organization.findUnique({ where: { slug: targetSlug } });
  if (!org) {
    throw new Error(
      `Target demo organization "${targetSlug}" does not exist. Run "npm run db:seed" first.`,
    );
  }
  if (!org.isDemo || org.id !== DEFAULT_DEMO_ORGANIZATION_ID) {
    throw new Error(
      `Bootstrap aborted: organization "${org.slug}" (${org.id}) is not the designated synthetic DEMO workspace.`,
    );
  }
  if (org.status !== 'ACTIVE') {
    throw new Error(`Bootstrap aborted: demo organization "${org.slug}" is not ACTIVE.`);
  }

  const userInclude = {
    memberships: {
      include: {
        organization: { select: { isDemo: true as const } },
        roles: { select: { role: true as const } },
      },
    },
  };

  // Safe revocation mode: disable interactive demo accounts and revoke active sessions
  if (options.disableAccounts) {
    const now = new Date();
    const results: ProvisionedDemoUserReport[] = [];

    for (const spec of INTERACTIVE_DEMO_USERS) {
      const existing =
        (await client.user.findUnique({ where: { id: spec.id }, include: userInclude })) ??
        (await client.user.findUnique({ where: { email: spec.email }, include: userInclude }));

      if (!existing) {
        results.push({
          id: spec.id,
          email: spec.email,
          displayName: spec.displayName,
          role: spec.role,
          action: 'PRESERVED',
        });
        continue;
      }

      if (existing.isPlatformAdmin || existing.memberships.some((m) => !m.organization.isDemo)) {
        throw new Error(
          `Safety guard aborted: account "${existing.email}" is privileged or operational and will not be modified.`,
        );
      }

      await client.user.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      await client.session.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await client.auditLog.create({
        data: {
          organizationId: org.id,
          actorUserId: null,
          action: 'demo.interactive_user_disabled',
          resourceType: 'user',
          resourceId: existing.id,
          metadata: { role: spec.role, organizationSlug: org.slug },
        },
      });

      results.push({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName,
        role: spec.role,
        action: 'DISABLED',
      });
    }

    return {
      organizationId: org.id,
      organizationSlug: org.slug,
      mode: 'DISABLE',
      users: results,
    };
  }

  // Provision mode: validate all 6 independently configured passwords upfront before writing anything
  const passwords = options.passwordsByEnvVar ?? {};
  const validatedPasswords = new Map<string, string>();
  const seenPasswords = new Set<string>();

  for (const spec of INTERACTIVE_DEMO_USERS) {
    const validated = validateStrongDemoPassword(
      spec.passwordEnvVar,
      passwords[spec.passwordEnvVar],
    );
    if (seenPasswords.has(validated)) {
      throw new Error(
        `Password reuse detected for "${spec.passwordEnvVar}". Each interactive demo role must use an independent password.`,
      );
    }
    seenPasswords.add(validated);
    validatedPasswords.set(spec.id, validated);
  }

  const results: ProvisionedDemoUserReport[] = [];
  const now = new Date();

  for (const spec of INTERACTIVE_DEMO_USERS) {
    const existing =
      (await client.user.findUnique({ where: { id: spec.id }, include: userInclude })) ??
      (await client.user.findUnique({ where: { email: spec.email }, include: userInclude }));

    if (!existing) {
      const passwordHash = await hashPassword(validatedPasswords.get(spec.id)!);
      const created = await client.user.create({
        data: {
          id: spec.id,
          email: spec.email,
          displayName: spec.displayName,
          passwordHash,
          isActive: true,
          isPlatformAdmin: false,
          memberships: {
            create: {
              organizationId: org.id,
              status: 'ACTIVE',
              joinedAt: now,
              roles: {
                create: { role: spec.role },
              },
            },
          },
        },
      });

      await client.auditLog.create({
        data: {
          organizationId: org.id,
          actorUserId: null,
          action: 'demo.interactive_user_provisioned',
          resourceType: 'user',
          resourceId: created.id,
          metadata: { role: spec.role, organizationSlug: org.slug },
        },
      });

      results.push({
        id: created.id,
        email: created.email,
        displayName: created.displayName,
        role: spec.role,
        action: 'CREATED',
      });
      continue;
    }

    if (existing.isPlatformAdmin) {
      throw new Error(
        `Safety guard aborted: account "${existing.email}" is a Platform Administrator and will not be modified.`,
      );
    }
    if (existing.memberships.some((m) => !m.organization.isDemo || m.organizationId !== org.id)) {
      throw new Error(
        `Safety guard aborted: account "${existing.email}" belongs to another organization and will not be modified.`,
      );
    }

    const demoMembership = existing.memberships.find((m) => m.organizationId === org.id);
    const roles = demoMembership?.roles.map((r) => r.role) ?? [];
    if (roles.length !== 1 || roles[0] !== spec.role) {
      throw new Error(
        `Safety guard aborted: account "${existing.email}" does not hold exact expected role ${spec.role} (found: ${roles.join(', ') || 'none'}). Resolve manually.`,
      );
    }

    if (!existing.isActive || options.rotatePasswords) {
      const updateData: { isActive?: boolean; passwordHash?: string } = {};
      if (!existing.isActive) updateData.isActive = true;
      if (options.rotatePasswords) {
        updateData.passwordHash = await hashPassword(validatedPasswords.get(spec.id)!);
      }
      await client.user.update({ where: { id: existing.id }, data: updateData });
      await client.auditLog.create({
        data: {
          organizationId: org.id,
          actorUserId: null,
          action: 'demo.interactive_user_updated',
          resourceType: 'user',
          resourceId: existing.id,
          metadata: {
            role: spec.role,
            organizationSlug: org.slug,
            reactivated: !existing.isActive,
            passwordRotated: Boolean(options.rotatePasswords),
          },
        },
      });

      results.push({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName,
        role: spec.role,
        action: 'UPDATED',
      });
      continue;
    }

    results.push({
      id: existing.id,
      email: existing.email,
      displayName: existing.displayName,
      role: spec.role,
      action: 'PRESERVED',
    });
  }

  return {
    organizationId: org.id,
    organizationSlug: org.slug,
    mode: 'PROVISION',
    users: results,
  };
}

async function runCli(): Promise<void> {
  const enabled = process.env.DEMO_BOOTSTRAP_ENABLED === 'true';
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const demoEnvironmentMode = process.env.DEMO_ENVIRONMENT_MODE === 'true';
  const rotatePasswords = process.env.DEMO_BOOTSTRAP_ROTATE_PASSWORDS === 'true';
  const disableAccounts = process.env.DEMO_BOOTSTRAP_DISABLE === 'true';

  const passwordsByEnvVar: Record<string, string | undefined> = {};
  for (const spec of INTERACTIVE_DEMO_USERS) {
    passwordsByEnvVar[spec.passwordEnvVar] = process.env[spec.passwordEnvVar];
  }

  try {
    const result = await bootstrapInteractiveDemoUsers({
      enabled,
      nodeEnv,
      demoEnvironmentMode,
      rotatePasswords,
      disableAccounts,
      passwordsByEnvVar,
    });

    // Never log passwords -- report non-sensitive identities and actions only
    logger.info('Interactive DEMO user bootstrap completed.', {
      organizationId: result.organizationId,
      organizationSlug: result.organizationSlug,
      mode: result.mode,
      users: result.users.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        action: u.action,
      })),
    });
  } catch (error) {
    logger.error('Interactive DEMO user bootstrap failed.', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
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
