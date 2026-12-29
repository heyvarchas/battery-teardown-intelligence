import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../..');
const rootEnvPath = path.resolve(repoRoot, '.env');

if (
  process.env.NODE_ENV !== 'test' &&
  fs.existsSync(rootEnvPath) &&
  typeof process.loadEnvFile === 'function'
) {
  process.loadEnvFile(rootEnvPath);
}

export const SUPPORTED_NODE_ENVS = ['development', 'test', 'staging', 'production'] as const;
export type NodeEnvironment = (typeof SUPPORTED_NODE_ENVS)[number];

export const SUPPORTED_LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof SUPPORTED_LOG_LEVELS)[number];

const INSECURE_SECRET_PATTERNS = [
  'replace_with',
  'change_me',
  'changeme',
  'placeholder',
  'your-secret',
  'your_secret',
  'example',
  'default_secret',
  'dev-secret',
  'insecure',
  'password123',
];

export interface ValidatedEnvConfig {
  nodeEnv: NodeEnvironment;
  isStrictEnv: boolean;
  appName: string;
  port: number;
  databaseUrl: string | null;
  corsOrigins: string[];
  corsOrigin: string;
  logLevel: LogLevel;
  authSecret: string;
  sessionCookieName: string;
  cookieSecure: boolean;
  sessionTtlMs: number;
  evidenceStorageDir: string;
  evidenceMaxFileSizeBytes: number;
  trustProxy: boolean | number | string;
  allowFirstUserBootstrap: boolean;
  allowPublicRegistration: boolean;
  rateLimitAuthWindowMs: number;
  rateLimitAuthMax: number;
}

function parseNodeEnv(raw: string | undefined): NodeEnvironment {
  const value = (raw ?? 'development').trim().toLowerCase();
  if ((SUPPORTED_NODE_ENVS as readonly string[]).includes(value)) {
    return value as NodeEnvironment;
  }
  throw new Error(
    `Invalid NODE_ENV value: "${raw}". Expected one of: ${SUPPORTED_NODE_ENVS.join(', ')}.`,
  );
}

function parseLogLevel(raw: string | undefined, nodeEnv: NodeEnvironment): LogLevel {
  const fallback: LogLevel = nodeEnv === 'test' ? 'error' : 'info';
  if (!raw || !raw.trim()) return fallback;
  const value = raw.trim().toLowerCase();
  if ((SUPPORTED_LOG_LEVELS as readonly string[]).includes(value)) {
    return value as LogLevel;
  }
  throw new Error(
    `Invalid LOG_LEVEL value: "${raw}". Expected one of: ${SUPPORTED_LOG_LEVELS.join(', ')}.`,
  );
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (Number.isNaN(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid PORT value: "${raw}". Expected an integer between 1 and 65535.`);
  }
  return parsed;
}

function parsePositiveNumber(raw: string | undefined, fallback: number, name: string): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name} value: "${raw}". Expected a positive number.`);
  }
  return parsed;
}

function parseBoolean(raw: string | undefined, fallback: boolean, name: string): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === 'true' || norm === '1') return true;
  if (norm === 'false' || norm === '0') return false;
  throw new Error(`Invalid ${name} value: "${raw}". Expected "true" or "false".`);
}

function parseTrustProxy(raw: string | undefined): boolean | number | string {
  if (!raw || !raw.trim()) return false;
  const value = raw.trim();
  if (value === 'false' || value === '0') return false;
  if (value === 'true') return true;
  const num = Number.parseInt(value, 10);
  if (!Number.isNaN(num) && String(num) === value && num >= 0) {
    return num;
  }
  return value;
}

export function isStrongAuthSecret(secret: string): { ok: true } | { ok: false; reason: string } {
  const trimmed = secret.trim();
  if (trimmed.length < 32) {
    return { ok: false, reason: 'AUTH_SECRET must be at least 32 characters long.' };
  }
  const lower = trimmed.toLowerCase();
  for (const pattern of INSECURE_SECRET_PATTERNS) {
    if (lower.includes(pattern)) {
      return {
        ok: false,
        reason: `AUTH_SECRET appears to contain an insecure placeholder pattern ("${pattern}"). Generate a random secret.`,
      };
    }
  }
  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < 8) {
    return {
      ok: false,
      reason: 'AUTH_SECRET has insufficient character diversity (minimum 8 distinct characters).',
    };
  }
  return { ok: true };
}

function parseCorsOrigins(raw: string | undefined, nodeEnv: NodeEnvironment): string[] {
  const isStrict = nodeEnv === 'production' || nodeEnv === 'staging';
  if (!raw || !raw.trim()) {
    if (isStrict) {
      throw new Error(
        `CORS_ORIGIN must be explicitly configured in ${nodeEnv} (comma-separated HTTP(S) origins).`,
      );
    }
    return ['http://localhost:5173'];
  }

  const origins = raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0);

  if (origins.length === 0) {
    throw new Error('CORS_ORIGIN must contain at least one valid origin.');
  }

  for (const origin of origins) {
    if (origin === '*') {
      throw new Error(
        'CORS_ORIGIN cannot be "*" when credentials (HTTP-only cookies) are enabled.',
      );
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN entry: "${origin}". Expected a full http(s) origin.`);
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error(`Invalid CORS_ORIGIN protocol for "${origin}". Use http:// or https://.`);
    }
    if (
      nodeEnv === 'production' &&
      (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1')
    ) {
      throw new Error(
        `CORS_ORIGIN cannot reference localhost/127.0.0.1 in production ("${origin}").`,
      );
    }
  }

  return origins;
}

function validateDatabaseUrl(raw: string | undefined, isStrict: boolean): string | null {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    if (isStrict) {
      throw new Error(
        'DATABASE_URL must be explicitly set to a valid PostgreSQL connection string in staging/production.',
      );
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// protocol.');
  }
  if (isStrict && parsed.password.toLowerCase().includes('change_me')) {
    throw new Error(
      'DATABASE_URL uses a placeholder password ("change_me"). Configure a real secret.',
    );
  }
  return trimmed;
}

/**
 * Validates environment configuration with strict fail-fast rules for staging and production.
 * Exported separately from the singleton so tests can verify invalid startup configurations cleanly.
 */
export function validateEnvConfig(
  rawEnv: Record<string, string | undefined>,
  baseDir: string = repoRoot,
): ValidatedEnvConfig {
  const nodeEnv = parseNodeEnv(rawEnv.NODE_ENV);
  const isStrictEnv = nodeEnv === 'production' || nodeEnv === 'staging';

  const configuredSecret = rawEnv.AUTH_SECRET?.trim();
  let authSecret: string;
  if (isStrictEnv) {
    if (!configuredSecret) {
      throw new Error(
        `AUTH_SECRET is required in ${nodeEnv}. Generate a persistent random secret (>= 32 chars).`,
      );
    }
    const check = isStrongAuthSecret(configuredSecret);
    if (!check.ok) {
      throw new Error(check.reason);
    }
    authSecret = configuredSecret;
  } else if (configuredSecret) {
    const check = isStrongAuthSecret(configuredSecret);
    if (!check.ok && nodeEnv !== 'test') {
      // Fall back to ephemeral dev secret if .env still has example placeholder in local dev
      authSecret = crypto.randomBytes(32).toString('hex');
    } else if (configuredSecret.length >= 32) {
      authSecret = configuredSecret;
    } else {
      authSecret = crypto.randomBytes(32).toString('hex');
    }
  } else {
    authSecret = crypto.randomBytes(32).toString('hex');
  }

  const databaseUrl = validateDatabaseUrl(rawEnv.DATABASE_URL, isStrictEnv);
  const corsOrigins = parseCorsOrigins(rawEnv.CORS_ORIGIN, nodeEnv);

  const sessionTtlHours = parsePositiveNumber(rawEnv.SESSION_TTL_HOURS, 24, 'SESSION_TTL_HOURS');
  const evidenceMaxFileSizeBytes = Math.round(
    parsePositiveNumber(
      rawEnv.EVIDENCE_MAX_FILE_SIZE_BYTES,
      10 * 1024 * 1024,
      'EVIDENCE_MAX_FILE_SIZE_BYTES',
    ),
  );
  const evidenceStorageDir = rawEnv.EVIDENCE_STORAGE_DIR?.trim()
    ? path.resolve(baseDir, rawEnv.EVIDENCE_STORAGE_DIR.trim())
    : path.resolve(baseDir, 'storage/evidence');

  const cookieSecure = parseBoolean(rawEnv.COOKIE_SECURE, isStrictEnv, 'COOKIE_SECURE');

  // Uncontrolled first-registration admin promotion is NEVER allowed in staging or production
  const requestedLegacyBootstrap = parseBoolean(
    rawEnv.ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP,
    nodeEnv === 'test',
    'ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP',
  );
  if (isStrictEnv && requestedLegacyBootstrap) {
    throw new Error(
      `ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP cannot be enabled in ${nodeEnv}. Use the controlled CLI bootstrap (npm run admin:bootstrap).`,
    );
  }
  const allowFirstUserBootstrap = isStrictEnv ? false : requestedLegacyBootstrap;

  const allowPublicRegistration = parseBoolean(
    rawEnv.ALLOW_PUBLIC_REGISTRATION,
    !isStrictEnv,
    'ALLOW_PUBLIC_REGISTRATION',
  );

  const rateLimitAuthWindowMs = Math.round(
    parsePositiveNumber(
      rawEnv.RATE_LIMIT_AUTH_WINDOW_MS,
      15 * 60 * 1000,
      'RATE_LIMIT_AUTH_WINDOW_MS',
    ),
  );
  const rateLimitAuthMax = Math.round(
    parsePositiveNumber(rawEnv.RATE_LIMIT_AUTH_MAX, isStrictEnv ? 20 : 100, 'RATE_LIMIT_AUTH_MAX'),
  );

  return {
    nodeEnv,
    isStrictEnv,
    appName: rawEnv.APP_NAME?.trim() || 'battery-teardown-api',
    port: parsePort(rawEnv.PORT, 3000),
    databaseUrl,
    corsOrigins,
    corsOrigin: corsOrigins[0]!,
    logLevel: parseLogLevel(rawEnv.LOG_LEVEL, nodeEnv),
    authSecret,
    sessionCookieName: rawEnv.SESSION_COOKIE_NAME?.trim() || 'bti_session',
    cookieSecure,
    sessionTtlMs: Math.round(sessionTtlHours * 60 * 60 * 1000),
    evidenceStorageDir,
    evidenceMaxFileSizeBytes,
    trustProxy: parseTrustProxy(rawEnv.TRUST_PROXY),
    allowFirstUserBootstrap,
    allowPublicRegistration,
    rateLimitAuthWindowMs,
    rateLimitAuthMax,
  };
}

export const env: ValidatedEnvConfig = validateEnvConfig(process.env);
