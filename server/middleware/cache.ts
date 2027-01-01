import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { getEnv } from '../config/env';

export interface PublicCacheOptions {
  maxAgeSeconds?: number;
  sMaxAgeSeconds: number;
  staleWhileRevalidateSeconds?: number;
}

export function setPublicCacheHeaders(res: Response, opts: PublicCacheOptions): void {
  const maxAge = Math.max(0, Math.floor(opts.maxAgeSeconds ?? 15));
  const sMaxAge = Math.max(0, Math.floor(opts.sMaxAgeSeconds));
  const swr = Math.max(0, Math.floor(opts.staleWhileRevalidateSeconds ?? sMaxAge * 2));

  res.setHeader(
    'Cache-Control',
    `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`
  );
  res.setHeader(
    'CDN-Cache-Control',
    `public, max-age=${sMaxAge}, stale-while-revalidate=${swr}`
  );
  res.setHeader('Vary', 'Accept-Encoding');
}

export function setPrivateNoStore(res: Response): void {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('CDN-Cache-Control', 'no-store');
}

export function sendCachedJson(
  req: Request,
  res: Response,
  payload: unknown,
  cacheOpts: PublicCacheOptions
): void {
  const body = JSON.stringify(payload);
  const etag = `W/"${crypto.createHash('sha1').update(body).digest('hex')}"`;
  setPublicCacheHeaders(res, cacheOpts);
  res.setHeader('ETag', etag);

  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(body);
}

export async function purgeCloudflareCache(paths: string[]): Promise<{ purged: boolean; reason?: string }> {
  const env = getEnv();
  if (!env.CF_ZONE_ID || !env.CF_API_TOKEN) {
    return { purged: false, reason: 'Cloudflare cache purge credentials not configured' };
  }

  const origin = env.APP_ORIGIN.replace(/\/$/, '');
  const files = Array.from(new Set(paths.map((p) => (p.startsWith('http') ? p : `${origin}${p}`)))).slice(
    0,
    30
  );

  if (files.length === 0) return { purged: false, reason: 'No URLs provided' };

  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(env.CF_ZONE_ID)}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.CF_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files }),
      }
    );

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.error(`[cf-cache] Purge failed (${response.status}): ${text}`);
      return { purged: false, reason: `HTTP ${response.status}` };
    }

    return { purged: true };
  } catch (err) {
    console.error('[cf-cache] Purge request error:', err);
    return { purged: false, reason: err instanceof Error ? err.message : 'Network error' };
  }
}
