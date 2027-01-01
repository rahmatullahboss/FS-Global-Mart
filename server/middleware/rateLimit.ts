import type { NextFunction, Request, Response } from 'express';
import { getPool } from '../db/client';
import { getEnv } from '../config/env';
import { AppError } from './errorHandler';

export function resolveClientIp(req: Request): string {
  const env = getEnv();
  if (env.TRUST_PROXY) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return cfIp.trim();
    }
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function rateLimit(options: {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
  keyFn?: (req: Request) => string;
}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identifier = options.keyFn ? options.keyFn(req) : resolveClientIp(req);
      const bucketKey = `${options.keyPrefix}:${identifier}`;
      const pool = getPool();

      // Atomic PostgreSQL UPSERT with TTL reset
      const result = await pool.query<{ count: number; reset_at: Date }>(
        `
        INSERT INTO rate_limit_buckets (bucket_key, count, reset_at)
        VALUES ($1, 1, NOW() + ($2 || ' seconds')::interval)
        ON CONFLICT (bucket_key) DO UPDATE
        SET
          count = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
            ELSE rate_limit_buckets.count + 1
          END,
          reset_at = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN NOW() + ($2 || ' seconds')::interval
            ELSE rate_limit_buckets.reset_at
          END
        RETURNING count, reset_at
        `,
        [bucketKey, String(options.windowSeconds)]
      );

      const row = result.rows[0];
      const remaining = Math.max(0, options.maxRequests - row.count);
      const resetEpoch = Math.ceil(new Date(row.reset_at).getTime() / 1000);

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(resetEpoch));

      if (row.count > options.maxRequests) {
        const retryAfter = Math.max(1, resetEpoch - Math.floor(Date.now() / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        return next(
          new AppError(
            429,
            'RATE_LIMITED',
            'Too many requests. Please wait a moment before trying again.'
          )
        );
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function rejectHoneypot(req: Request, _res: Response, next: NextFunction): void {
  const body = req.body as Record<string, unknown> | undefined;
  const honeypot = body?.website ?? body?.hp_field ?? body?.companyWebsite;
  if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
    return next(new AppError(400, 'BOT_DETECTED', 'Submission rejected.'));
  }
  return next();
}

export async function verifyTurnstile(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const env = getEnv();
    if (!env.TURNSTILE_SECRET_KEY) {
      return next();
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const token =
      (typeof body.turnstileToken === 'string' && body.turnstileToken.trim()) ||
      (typeof req.headers['cf-turnstile-response'] === 'string' &&
        req.headers['cf-turnstile-response'].trim()) ||
      '';

    if (!token) {
      return next(
        new AppError(400, 'TURNSTILE_REQUIRED', 'Human verification (Turnstile) token is required.')
      );
    }

    const form = new URLSearchParams();
    form.set('secret', env.TURNSTILE_SECRET_KEY);
    form.set('response', token);
    form.set('remoteip', resolveClientIp(req));

    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    const data = (await response.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!data.success) {
      return next(
        new AppError(403, 'TURNSTILE_FAILED', 'Human verification failed. Please retry.', {
          codes: data['error-codes'] ?? [],
        })
      );
    }

    return next();
  } catch (err) {
    return next(err);
  }
}
