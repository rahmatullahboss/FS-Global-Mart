// @ts-expect-error cloudflare:node is provided by the Cloudflare Workers runtime (nodejs_compat)
import { httpServerHandler } from 'cloudflare:node';
import { createApp } from './app';
import { parseEnvRecord } from './config/env';
import { createRequestDb } from './db/client';
import { ensureAdditiveSchema } from './db/ensureSchema';
import { pruneExpiredOperationalRows } from './db/maintenance';
import {
  runWithRequestContext,
  type WorkerFetcher,
  type WorkerR2Bucket,
} from './runtime/context';
import { processOutboxEventsBatch } from './services/meilisearch';

export interface CloudflareWorkerEnv {
  HYPERDRIVE?: {
    connectionString: string;
  };
  R2_MEDIA_PUBLIC?: WorkerR2Bucket;
  MEILI_VPC?: WorkerFetcher;
  ASSETS?: WorkerFetcher;
  [key: string]: unknown;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Create Express app once and bind to an internal Node HTTP server for httpServerHandler
const app = createApp();
const server = app.listen(0);
const expressHandler = httpServerHandler(server);

function buildAppEnvFromWorkerBindings(env: CloudflareWorkerEnv, requestUrl?: string) {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      raw[k] = v;
    }
  }
  if (!raw.NODE_ENV) raw.NODE_ENV = 'production';
  if (!raw.TRUST_PROXY) raw.TRUST_PROXY = 'true';
  if (!raw.SESSION_COOKIE_SECURE) raw.SESSION_COOKIE_SECURE = 'true';
  if (!raw.APP_ORIGIN && requestUrl) {
    try {
      raw.APP_ORIGIN = new URL(requestUrl).origin;
    } catch {
      // keep default
    }
  }
  if (env.HYPERDRIVE?.connectionString) {
    raw.DATABASE_URL = env.HYPERDRIVE.connectionString;
  }
  return parseEnvRecord(raw);
}

export default {
  async fetch(
    request: Request,
    env: CloudflareWorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const isApiOrSeo =
      url.pathname.startsWith('/api/') ||
      url.pathname === '/api' ||
      url.pathname === '/sitemap.xml' ||
      url.pathname === '/robots.txt';

    // Serve Vite SPA frontend assets directly from Cloudflare Workers Static Assets
    if (!isApiOrSeo && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const appEnv = buildAppEnvFromWorkerBindings(env, request.url);
    const usingHyperdrive = Boolean(env.HYPERDRIVE?.connectionString);
    const { pool, db, close } = createRequestDb(appEnv.DATABASE_URL, 5);

    try {
      await ensureAdditiveSchema(pool);
      const response = await runWithRequestContext(
        {
          runtime: 'cloudflare-workers',
          env: appEnv,
          pool,
          db,
          usingHyperdrive,
          r2Public: env.R2_MEDIA_PUBLIC,
          meiliVpc: env.MEILI_VPC,
        },
        async () => expressHandler.fetch(request, env, ctx)
      );
      ctx.waitUntil(close());
      return response;
    } catch (err) {
      ctx.waitUntil(close());
      throw err;
    }
  },

  async scheduled(
    _controller: unknown,
    env: CloudflareWorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    const appEnv = buildAppEnvFromWorkerBindings(env);
    const usingHyperdrive = Boolean(env.HYPERDRIVE?.connectionString);
    const { pool, db, close } = createRequestDb(appEnv.DATABASE_URL, 2);

    try {
      await runWithRequestContext(
        {
          runtime: 'cloudflare-workers',
          env: appEnv,
          pool,
          db,
          usingHyperdrive,
          r2Public: env.R2_MEDIA_PUBLIC,
          meiliVpc: env.MEILI_VPC,
        },
        async () => {
          if (env.MEILI_VPC || env.MEILI_HOST) {
            await processOutboxEventsBatch(50);
          }
          await pruneExpiredOperationalRows(pool).catch((err) => {
            console.warn('[maintenance] Operational table prune error:', err);
          });
        }
      );
    } finally {
      ctx.waitUntil(close());
    }
  },
};
