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

  const rawErr = err as {
    code?: string;
    constraint?: string;
    detail?: string;
    status?: number;
    message?: string;
    cause?: { code?: string; constraint?: string; detail?: string; message?: string };
  };
  const pgErr = rawErr?.code ? rawErr : rawErr?.cause && typeof rawErr.cause === 'object' ? rawErr.cause : rawErr;

  if (pgErr?.code === '23505') {
    const constraint = pgErr.constraint || '';
    let conflictMsg = 'A record with this unique value already exists.';
    if (constraint.includes('sku')) {
      conflictMsg = 'A product variant with this SKU already exists.';
    } else if (constraint.includes('barcode')) {
      conflictMsg = 'A product variant with this barcode already exists.';
    } else if (constraint.includes('slug')) {
      conflictMsg = 'A record with this URL slug already exists.';
    } else if (constraint.includes('admin_users_email')) {
      conflictMsg = 'A staff account with this email address already exists.';
    } else if (constraint.includes('email')) {
      conflictMsg = 'An account with this email address already exists.';
    }
    res.status(409).json(
      fail('CONFLICT', conflictMsg, {
        constraint: pgErr.constraint,
        ...(pgErr.detail ? { detail: pgErr.detail } : {}),
      })
    );
    return;
  }

  if (pgErr?.code === '23503') {
    res.status(409).json(
      fail('CONFLICT', 'This operation references a related record that does not exist or is still in use.', {
        constraint: pgErr.constraint,
        ...(pgErr.detail ? { detail: pgErr.detail } : {}),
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

  if (rawErr?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json(fail('FILE_TOO_LARGE', 'Uploaded file exceeds the 5MB limit.'));
    return;
  }

  if (typeof rawErr?.status === 'number' && rawErr.status >= 400 && rawErr.status < 500) {
    res.status(rawErr.status).json(fail('BAD_REQUEST', rawErr.message || 'Invalid request.'));
    return;
  }

  console.error('[api] Unhandled error:', err);
  res.status(500).json(fail('INTERNAL_ERROR', 'An unexpected server error occurred.'));
}
