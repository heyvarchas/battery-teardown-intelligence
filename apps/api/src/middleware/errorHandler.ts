import type { ApiErrorDetail, ApiErrorResponse } from '@battery-teardown/shared';
import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

import { env } from '../config/env.js';
import { logger } from '../observability/logger.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(statusCode: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

interface HttpSyntaxError extends SyntaxError {
  status?: number;
  body?: unknown;
}

function isMalformedJsonError(err: unknown): err is HttpSyntaxError {
  return (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as HttpSyntaxError).status === 400 &&
    'body' in err
  );
}

function formatZodDetails(error: ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    ...(issue.path.length > 0 ? { field: issue.path.join('.') } : {}),
    message: issue.message,
  }));
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  let statusCode = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = 'An unexpected error occurred.';
  let details: ApiErrorDetail[] | undefined;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed.';
    details = formatZodDetails(err);
  } else if (isMalformedJsonError(err)) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains malformed JSON.';
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2025') {
      statusCode = 404;
      code = 'NOT_FOUND';
      message = 'The requested record was not found.';
    } else if (err.code === 'P2002') {
      statusCode = 409;
      code = 'CONFLICT';
      message = 'A conflicting record already exists.';
    } else if (err.code === 'P2003') {
      statusCode = 409;
      code = 'RESOURCE_IN_USE';
      message = 'This record is referenced by existing operational records and cannot be deleted.';
    } else {
      statusCode = 500;
      code = 'DATABASE_ERROR';
      message = 'A database error occurred while processing the request.';
    }
  } else if (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    (err.message.includes('code: "23001"') ||
      err.message.includes('violates RESTRICT setting of foreign key constraint'))
  ) {
    statusCode = 409;
    code = 'RESOURCE_IN_USE';
    message = 'This record is referenced by existing operational records and cannot be deleted.';
  } else if (
    err instanceof Prisma.PrismaClientInitializationError ||
    err instanceof Prisma.PrismaClientRustPanicError
  ) {
    statusCode = 503;
    code = 'DATABASE_UNAVAILABLE';
    message = 'Database service is temporarily unavailable.';
  } else if (err instanceof Error && !env.isStrictEnv) {
    message = err.message;
  }

  if (statusCode >= 500) {
    logger.error('api.unhandled_error', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      statusCode,
      code,
      error: err,
    });
  }

  const response: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    timestamp: new Date().toISOString(),
  };

  res.status(statusCode).json(response);
};
