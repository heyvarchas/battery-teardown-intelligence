import type { Request, RequestHandler } from 'express';

import { AppError } from './errorHandler.js';

interface Bucket {
  count: number;
  resetAtMs: number;
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  now?: () => Date;
  maxTrackedKeys?: number;
  keyGenerator?: (req: Request) => string;
}

/**
 * Bounded in-memory fixed-window rate limiter for authentication endpoints.
 * For multi-replica deployments behind a load balancer, replace the backing map with Redis.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const getNow = options.now ?? (() => new Date());
  const maxTrackedKeys = options.maxTrackedKeys ?? 10_000;

  function pruneExpired(nowMs: number): void {
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        buckets.delete(key);
      }
    }
  }

  return (req, res, next) => {
    const nowMs = getNow().getTime();

    if (buckets.size >= maxTrackedKeys) {
      pruneExpired(nowMs);
      if (buckets.size >= maxTrackedKeys) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey);
        }
      }
    }

    const identity = options.keyGenerator
      ? options.keyGenerator(req)
      : (req.ip ?? req.socket.remoteAddress ?? 'unknown');
    const bucketKey = `${options.keyPrefix}:${identity}`;

    let bucket = buckets.get(bucketKey);
    if (!bucket || bucket.resetAtMs <= nowMs) {
      bucket = { count: 0, resetAtMs: nowMs + options.windowMs };
      buckets.set(bucketKey, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.maxRequests - bucket.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAtMs - nowMs) / 1000));

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (bucket.count > options.maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(
        new AppError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Too many authentication attempts. Please wait before retrying.',
        ),
      );
      return;
    }

    next();
  };
}
