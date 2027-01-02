import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { sql } from 'drizzle-orm';
import { getAllowedOrigins, getEnv } from './config/env';
import { getDb } from './db/client';
import { getRequestContext } from './runtime/context';
import { globalErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { setPrivateNoStore } from './middleware/cache';
import { attachSeoRoutes, catalogRouter } from './routes/catalog';
import { checkoutRouter } from './routes/checkout';
import { accountRouter } from './routes/account';
import webhooksRouter from './routes/webhooks';
import adminRouter from './routes/admin';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const env = getEnv();
        const allowedOrigins = new Set(getAllowedOrigins(env));
        if (allowedOrigins.has(origin) || env.NODE_ENV !== 'production') {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Live health probe (PostgreSQL connectivity + runtime/integration readiness)
  app.get('/api/v1/health', async (_req, res, next) => {
    try {
      setPrivateNoStore(res);
      const env = getEnv();
      const ctx = getRequestContext();
      const db = getDb();
      const started = Date.now();
      await db.execute(sql`SELECT 1`);
      res.json({
        status: 'ok',
        runtime: ctx?.runtime ?? 'node',
        db: 'connected',
        dbDriver: ctx?.usingHyperdrive ? 'hyperdrive' : 'pg-pool',
        dbLatencyMs: Date.now() - started,
        searchEngine: ctx?.meiliVpc ? 'meilisearch-vpc' : env.MEILI_HOST ? 'meilisearch' : 'postgres',
        mediaStorage: ctx?.r2Public ? 'r2-binding' : env.R2_BUCKET ? 'r2-s3' : 'unconfigured',
        couriers: {
          steadfast: Boolean(env.STEADFAST_API_KEY && env.STEADFAST_SECRET_KEY),
          pathao: Boolean(env.PATHAO_CLIENT_ID && env.PATHAO_STORE_ID),
          redx: Boolean(env.REDX_API_TOKEN && env.REDX_PICKUP_AREA_ID),
        },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Public R2 media delivery proxy when running on Cloudflare Workers with R2_MEDIA_PUBLIC binding
  app.get('/api/v1/media/*', async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx?.r2Public) {
        return res.status(404).json({ error: { code: 'MEDIA_NOT_FOUND', message: 'Not found' } });
      }
      const key = (req.params as Record<string, string>)[0]?.replace(/^\/+/, '');
      if (!key || key.includes('..')) {
        return res.status(400).json({ error: { code: 'INVALID_KEY', message: 'Invalid media key' } });
      }
      const obj = await ctx.r2Public.get(key);
      if (!obj) {
        return res.status(404).json({ error: { code: 'MEDIA_NOT_FOUND', message: 'Media not found' } });
      }
      const cacheControl =
        obj.httpMetadata?.cacheControl || 'public, max-age=31536000, immutable';
      res.setHeader('Cache-Control', cacheControl);
      if (obj.httpEtag) {
        res.setHeader('ETag', obj.httpEtag);
        if (req.headers['if-none-match'] === obj.httpEtag) {
          return res.status(304).end();
        }
      }
      const buf = Buffer.from(await obj.arrayBuffer());
      res.setHeader('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
      return res.send(buf);
    } catch (err) {
      return next(err);
    }
  });

  // Root SEO endpoints only (/sitemap.xml and /robots.txt) — do not mount full catalogRouter at '/'
  attachSeoRoutes(app);

  // Versioned REST API (/api/v1)
  app.use('/api/v1', catalogRouter);
  app.use('/api/v1', checkoutRouter);
  app.use('/api/v1', accountRouter);
  app.use('/api/v1', webhooksRouter);
  app.use('/api/v1', adminRouter);

  // JSON 404 for unknown API paths
  app.use('/api', notFoundHandler);

  // Global JSON error handler
  app.use(globalErrorHandler);

  return app;
}
