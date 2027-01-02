import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getEnv } from './server/config/env';
import { closeDbPool, getPool } from './server/db/client';
import { ensureAdditiveSchema } from './server/db/ensureSchema';
import { pruneExpiredOperationalRows } from './server/db/maintenance';
import { createApp } from './server/app';
import { configureMeilisearchIndex, processOutboxEventsBatch } from './server/services/meilisearch';

async function startServer() {
  const env = getEnv();
  await ensureAdditiveSchema(getPool());
  const app = createApp();

  if (env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        immutable: true,
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Configure Meilisearch index & start domain_events_outbox sync worker when MEILI_HOST is set
  let outboxTimer: ReturnType<typeof setInterval> | null = null;
  if (env.MEILI_HOST) {
    void configureMeilisearchIndex();
    outboxTimer = setInterval(() => {
      void processOutboxEventsBatch(50).catch((err) => {
        console.warn('[outbox] Meilisearch sync batch error:', err);
      });
    }, 15_000);
    outboxTimer.unref();
  }

  // Hourly prune of expired TTL rows (rate_limit_buckets, sessions, otp_challenges, idempotency_keys)
  const maintenanceTimer = setInterval(() => {
    void pruneExpiredOperationalRows(getPool()).catch((err) => {
      console.warn('[maintenance] Operational table prune error:', err);
    });
  }, 60 * 60 * 1000);
  maintenanceTimer.unref();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(
      `[fs-global-mart] Production API & Storefront listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[fs-global-mart] Received ${signal}, shutting down gracefully...`);
    if (outboxTimer) clearInterval(outboxTimer);
    clearInterval(maintenanceTimer);
    server.close(async () => {
      await closeDbPool();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[fs-global-mart] Fatal startup error:', err);
  process.exit(1);
});
