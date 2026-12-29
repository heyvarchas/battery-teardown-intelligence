import { env, type LogLevel } from '../config/env.js';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEY_PATTERN =
  /pass(word|phrase)?|secret|token|cookie|authorization|auth_?header|api_?key|private_?key|database_?url|credential/i;

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('postgres://') || value.startsWith('postgresql://')) {
      return '[REDACTED_DATABASE_URL]';
    }
    if (value.startsWith('$argon2')) {
      return '[REDACTED_HASH]';
    }
    return value;
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitive(value.message, depth + 1),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitive(v, depth + 1);
    }
  }
  return out;
}

export interface LogMeta {
  requestId?: string;
  [key: string]: unknown;
}

function emit(level: Exclude<LogLevel, 'silent'>, message: string, meta?: LogMeta): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[env.logLevel]) {
    return;
  }
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    service: env.appName,
    env: env.nodeEnv,
    message,
    ...(meta ? (redactSensitive(meta) as Record<string, unknown>) : {}),
  };
  const serialized = JSON.stringify(entry);
  if (level === 'error') {
    process.stderr.write(`${serialized}\n`);
  } else {
    process.stdout.write(`${serialized}\n`);
  }
}

export const logger = {
  debug(message: string, meta?: LogMeta): void {
    emit('debug', message, meta);
  },
  info(message: string, meta?: LogMeta): void {
    emit('info', message, meta);
  },
  warn(message: string, meta?: LogMeta): void {
    emit('warn', message, meta);
  },
  error(message: string, meta?: LogMeta): void {
    emit('error', message, meta);
  },
};
