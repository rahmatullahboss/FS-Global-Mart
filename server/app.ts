import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { sql } from 'drizzle-orm';
import { getAllowedOrigins, getEnv } from './config/env';
import { getDb } from './db/client';
import { globalErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { attachSeoRoutes, catalogRouter } from './routes/catalog';
import { checkoutRouter } from './routes/checkout';
import { accountRouter } from './routes/account';
import webhooksRouter from './routes/webhooks';
import adminRouter from './routes/admin';

export function createApp(): express.Express {
  const env = getEnv();
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const allowedOrigins = new Set(getAllowedOrigins(env));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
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

  // Live health probe (PostgreSQL connectivity + integration readiness booleans)
  app.get('/api/v1/health', async (_req, res, next) => {
    try {
      const db = getDb();
      const started = Date.now();
      await db.execute(sql`SELECT 1`);
      res.json({
        status: 'ok',
        db: 'connected',
        dbLatencyMs: Date.now() - started,
        searchEngine: env.MEILI_HOST ? 'meilisearch' : 'postgres',
        mediaStorage: env.R2_BUCKET ? 'r2' : 'unconfigured',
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
