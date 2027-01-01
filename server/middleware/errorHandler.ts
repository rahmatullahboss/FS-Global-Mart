import type { NextFunction, Request, Response } from 'express';
import { ZodError, z } from 'zod';
import type { ApiEnvelope } from '../../src/shared/types';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const HttpError = AppError;

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json(fail('NOT_FOUND', 'API endpoint not found.'));
}

export function ok<T>(data: T, meta?: ApiEnvelope<T>['meta']): ApiEnvelope<T> {
  return {
    success: true,
    data,
    ...(meta ? { meta } : {}),
    error: null,
  };
}

export function fail(code: string, message: string, details?: unknown): ApiEnvelope<null> {
  return {
    success: false,
    data: null,
    error: { code, message, ...(details !== undefined ? { details } : {}) },
  };
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function globalErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    res.status(err.status).json(fail(err.code, err.message, err.details));
    return;
  }

  if (err instanceof ZodError) {
    const flat = z.flattenError(err);
    res.status(400).json(
      fail('VALIDATION_ERROR', 'Request validation failed.', {
        formErrors: flat.formErrors,
        fieldErrors: flat.fieldErrors,
      })
    );
    return;
  }

  const pgErr = err as { code?: string; constraint?: string; detail?: string; status?: number; message?: string };

  if (pgErr?.code === '23505') {
    res.status(409).json(
      fail('CONFLICT', 'A record with this unique value already exists.', {
        constraint: pgErr.constraint,
      })
    );
    return;
  }

  if (pgErr?.code === '23514' && pgErr.constraint === 'product_variants_stock_non_negative') {
    res.status(409).json(
      fail('OUT_OF_STOCK', 'Insufficient variant stock to complete this operation.')
    );
    return;
  }

  if (pgErr?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json(fail('FILE_TOO_LARGE', 'Uploaded file exceeds the 5MB limit.'));
    return;
  }

  if (typeof pgErr?.status === 'number' && pgErr.status >= 400 && pgErr.status < 500) {
    res.status(pgErr.status).json(fail('BAD_REQUEST', pgErr.message || 'Invalid request.'));
    return;
  }

  console.error('[api] Unhandled error:', err);
  res.status(500).json(fail('INTERNAL_ERROR', 'An unexpected server error occurred.'));
}
