import type { RequestHandler } from 'express';

import { env } from '../config/env.js';

const NO_STORE_PREFIXES = ['/api/auth', '/api/admin', '/api/platform', '/api/notifications'];

export function createSecurityHeadersMiddleware(isStrictEnv = env.isStrictEnv): RequestHandler {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    if (isStrictEnv) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (NO_STORE_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
      res.setHeader('Cache-Control', 'no-store');
    }

    next();
  };
}
