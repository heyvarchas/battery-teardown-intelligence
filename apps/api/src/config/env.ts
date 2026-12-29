import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../..');
const rootEnvPath = path.resolve(repoRoot, '.env');

if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid PORT value: "${raw}". Expected an integer between 1 and 65535.`);
  }

  return parsed;
}

function parsePositiveNumber(raw: string | undefined, fallback: number, name: string): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name} value: "${raw}". Expected a positive number.`);
  }
  return parsed;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';

function resolveAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (nodeEnv === 'production') {
    throw new Error(
      'AUTH_SECRET must be set to a cryptographically strong value (>= 32 chars) in production.',
    );
  }
  return crypto.randomBytes(32).toString('hex');
}

const sessionTtlHours = parsePositiveNumber(process.env.SESSION_TTL_HOURS, 24, 'SESSION_TTL_HOURS');
const evidenceMaxFileSizeBytes = Math.round(
  parsePositiveNumber(
    process.env.EVIDENCE_MAX_FILE_SIZE_BYTES,
    10 * 1024 * 1024,
    'EVIDENCE_MAX_FILE_SIZE_BYTES',
  ),
);
const evidenceStorageDir = process.env.EVIDENCE_STORAGE_DIR?.trim()
  ? path.resolve(repoRoot, process.env.EVIDENCE_STORAGE_DIR.trim())
  : path.resolve(repoRoot, 'storage/evidence');

export const env = {
  nodeEnv,
  appName: process.env.APP_NAME ?? 'battery-teardown-api',
  port: parsePort(process.env.PORT, 3000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  authSecret: resolveAuthSecret(),
  sessionCookieName: process.env.SESSION_COOKIE_NAME?.trim() || 'bti_session',
  sessionTtlMs: Math.round(sessionTtlHours * 60 * 60 * 1000),
  evidenceStorageDir,
  evidenceMaxFileSizeBytes,
} as const;
