import { Pool, type PoolClient } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { getEnv } from '../config/env';
import { getRequestContext } from '../runtime/context';

export type Database = NodePgDatabase<typeof schema>;

let poolInstance: Pool | null = null;
let dbInstance: Database | null = null;

/**
 * Creates a fresh request-scoped Pool + Drizzle instance (used by Cloudflare Workers
 * with Hyperdrive, since I/O objects cannot be shared across Worker requests).
 */
export function createRequestDb(
  connectionString: string,
  max = 5
): { pool: Pool; db: Database; close: () => Promise<void> } {
  let isClosing = false;
  const pool = new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });
  pool.on('error', (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    // Cloudflare Workers / Hyperdrive tears down idle TCP sockets at request end;
    // real query errors reject their own promises and are logged by the error handler.
    if (isClosing || msg.includes('This socket has been closed')) {
      return;
    }
    console.error('[db] Request PostgreSQL pool error:', err);
  });
  const close = async () => {
    isClosing = true;
    await pool.end().catch(() => {});
  };
  return { pool, db: drizzle(pool, { schema }), close };
}

export function getPool(): Pool {
  const reqCtx = getRequestContext();
  if (reqCtx) return reqCtx.pool;
  if (poolInstance) return poolInstance;
  const env = getEnv();
  poolInstance = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  poolInstance.on('error', (err) => {
    console.error('[db] Unexpected PostgreSQL pool error:', err);
  });
  return poolInstance;
}

export function getDb(): Database {
  const reqCtx = getRequestContext();
  if (reqCtx) return reqCtx.db;
  if (dbInstance) return dbInstance;
  dbInstance = drizzle(getPool(), { schema });
  return dbInstance;
}

export async function withTransaction<T>(
  fn: (tx: Database, client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const txDb = drizzle(client, { schema });
    const result = await fn(txDb, client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    await getPool().query('SELECT 1');
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Database connection failed',
    };
  }
}

export async function closeDb(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}

export const closeDbPool = closeDb;
