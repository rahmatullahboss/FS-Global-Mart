import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool } from 'pg';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from '../db/schema';
import type { AppEnv } from '../config/env';

/**
 * Minimal Cloudflare R2Bucket interface so TypeScript compiles cleanly in both
 * Node.js and Cloudflare Workers without requiring global @cloudflare/workers-types.
 */
export interface WorkerR2ObjectBody {
  body: ReadableStream | null;
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  httpEtag?: string;
  size?: number;
}

export interface WorkerR2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | Uint8Array | string | ReadableStream,
    options?: {
      httpMetadata?: {
        contentType?: string;
        cacheControl?: string;
      };
    }
  ): Promise<unknown>;
  get(key: string): Promise<WorkerR2ObjectBody | null>;
}

/**
 * Minimal Cloudflare Fetcher interface (used by Workers VPC Services like MEILI_VPC).
 */
export interface WorkerFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface RequestRuntimeContext {
  runtime: 'cloudflare-workers' | 'node';
  env: AppEnv;
  pool: Pool;
  db: NodePgDatabase<typeof schema>;
  usingHyperdrive: boolean;
  r2Public?: WorkerR2Bucket;
  meiliVpc?: WorkerFetcher;
}

const runtimeStorage = new AsyncLocalStorage<RequestRuntimeContext>();

export function runWithRequestContext<T>(
  ctx: RequestRuntimeContext,
  fn: () => Promise<T>
): Promise<T> {
  return runtimeStorage.run(ctx, fn);
}

export function getRequestContext(): RequestRuntimeContext | undefined {
  return runtimeStorage.getStore();
}

export function isCloudflareWorkerContext(): boolean {
  return runtimeStorage.getStore()?.runtime === 'cloudflare-workers';
}
