import type { Request, RequestHandler } from 'express';

import { parseCookies } from '../auth/sessionTokens.js';
import { env } from '../config/env.js';
import type { MetricsRegistry } from '../observability/metrics.js';
import { AppError } from './errorHandler.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function getRequestOwnOrigins(req: Request): Set<string> {
  const own = new Set<string>();
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host')?.trim();
  if (!host) return own;
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http';
  const normalized = normalizeOrigin(`${proto}://${host}`);
  if (normalized) own.add(normalized);
  return own;
}

export interface CsrfOptions {
  allowedOrigins: readonly string[];
  sessionCookieName?: string;
  metrics?: MetricsRegistry;
}

/**
 * Defense-in-depth CSRF protection for cookie-authenticated and auth state-changing requests.
 * Combines SameSite=Lax cookies with Fetch Metadata (`Sec-Fetch-Site`) and strict
 * `Origin`/`Referer` allowlist checks so cross-site browser requests are rejected with 403.
 */
export function createCsrfProtectionMiddleware(options: CsrfOptions): RequestHandler {
  const cookieName = options.sessionCookieName ?? env.sessionCookieName;
  const normalizedAllowed = new Set(
    options.allowedOrigins.map((o) => normalizeOrigin(o)).filter((o): o is string => o !== null),
  );

  return (req, _res, next) => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const hasSessionCookie = Boolean(cookies[cookieName]);
    const isAuthMutation = req.path.startsWith('/api/auth/');

    if (!hasSessionCookie && !isAuthMutation) {
      next();
      return;
    }

    const secFetchSite = req.get('sec-fetch-site')?.trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      options.metrics?.recordCsrfBlocked();
      next(
        new AppError(
          403,
          'CSRF_CROSS_SITE_BLOCKED',
          'Cross-site state-changing requests are not permitted.',
        ),
      );
      return;
    }

    const originHeader = req.get('origin')?.trim();
    const refererHeader = req.get('referer')?.trim();
    const candidateRaw = originHeader || refererHeader;

    if (candidateRaw) {
      const candidateOrigin = normalizeOrigin(candidateRaw);
      const ownOrigins = getRequestOwnOrigins(req);

      const isAllowed =
        candidateOrigin !== null &&
        (normalizedAllowed.has(candidateOrigin) || ownOrigins.has(candidateOrigin));

      if (!isAllowed) {
        options.metrics?.recordCsrfBlocked();
        next(
          new AppError(
            403,
            'CSRF_ORIGIN_DENIED',
            'Request origin is not permitted for state-changing operations.',
          ),
        );
        return;
      }
    }

    next();
  };
}
