import { z } from 'zod';
import { getRequestContext } from '../runtime/context';

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    schema.optional()
  );

const boolFlag = (defaultValue: boolean) =>
  z.preprocess((val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return defaultValue;
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: emptyToUndefined(z.string().url()).default('http://localhost:3000'),
  CORS_ALLOWED_ORIGINS: z.string().default(''),
  TRUST_PROXY: boolFlag(true),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (PostgreSQL connection string)'),
  PG_POOL_MAX: z.coerce.number().int().min(2).max(100).default(20),

  ADMIN_SETUP_TOKEN: emptyToUndefined(z.string().min(16)),
  SESSION_COOKIE_SECURE: boolFlag(process.env.NODE_ENV === 'production'),

  MEILI_HOST: emptyToUndefined(z.string().url()),
  MEILI_MASTER_KEY: emptyToUndefined(z.string().min(8)),
  MEILI_INDEX_NAME: z.string().default('products'),

  R2_ACCOUNT_ID: emptyToUndefined(z.string()),
  R2_ACCESS_KEY_ID: emptyToUndefined(z.string()),
  R2_SECRET_ACCESS_KEY: emptyToUndefined(z.string()),
  R2_BUCKET: emptyToUndefined(z.string()),
  R2_PUBLIC_BASE_URL: emptyToUndefined(z.string().url()),

  CF_ZONE_ID: emptyToUndefined(z.string()),
  CF_API_TOKEN: emptyToUndefined(z.string()),
  TURNSTILE_SITE_KEY: emptyToUndefined(z.string()),
  TURNSTILE_SECRET_KEY: emptyToUndefined(z.string()),
  GOOGLE_CLIENT_ID: emptyToUndefined(z.string()),

  STEADFAST_API_URL: z.string().url().default('https://portal.packzy.com/api/v1'),
  STEADFAST_API_KEY: emptyToUndefined(z.string()),
  STEADFAST_SECRET_KEY: emptyToUndefined(z.string()),
  STEADFAST_WEBHOOK_TOKEN: emptyToUndefined(z.string()),

  PATHAO_BASE_URL: z.string().url().default('https://api-hermes.pathao.com'),
  PATHAO_CLIENT_ID: emptyToUndefined(z.string()),
  PATHAO_CLIENT_SECRET: emptyToUndefined(z.string()),
  PATHAO_USERNAME: emptyToUndefined(z.string()),
  PATHAO_PASSWORD: emptyToUndefined(z.string()),
  PATHAO_STORE_ID: emptyToUndefined(z.string()),
  PATHAO_WEBHOOK_SECRET: emptyToUndefined(z.string()),

  REDX_BASE_URL: z.string().url().default('https://openapi.redx.com.bd'),
  REDX_API_TOKEN: emptyToUndefined(z.string()),
  REDX_PICKUP_AREA_ID: emptyToUndefined(z.string()),

  SMS_PROVIDER: z.enum(['bulksmsbd', 'sslwireless']).default('bulksmsbd'),
  BULKSMSBD_API_KEY: emptyToUndefined(z.string()),
  BULKSMSBD_SENDER_ID: emptyToUndefined(z.string()),
  SSL_SMS_API_TOKEN: emptyToUndefined(z.string()),
  SSL_SMS_SID: emptyToUndefined(z.string()),

  BKASH_APP_KEY: emptyToUndefined(z.string()),
  BKASH_APP_SECRET: emptyToUndefined(z.string()),
  NAGAD_MERCHANT_ID: emptyToUndefined(z.string()),
  NAGAD_PRIVATE_KEY: emptyToUndefined(z.string()),
  SSLCZ_STORE_ID: emptyToUndefined(z.string()),
  SSLCZ_STORE_PASSWD: emptyToUndefined(z.string()),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function parseEnvRecord(raw: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error);
    const details = Object.entries(flat.fieldErrors)
      .map(([k, v]) => `${k}: ${(v ?? []).join(', ')}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export function getEnv(): AppEnv {
  const reqCtx = getRequestContext();
  if (reqCtx) return reqCtx.env;
  if (cachedEnv) return cachedEnv;
  cachedEnv = parseEnvRecord(process.env as Record<string, unknown>);
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}

export function getAllowedOrigins(env: AppEnv): string[] {
  const list = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (list.length > 0) return list;
  return [env.APP_ORIGIN];
}

export function getMeiliConfig(): { host?: string; key?: string; indexName: string } {
  const env = getEnv();
  return {
    host: env.MEILI_HOST,
    key: env.MEILI_MASTER_KEY,
    indexName: env.MEILI_INDEX_NAME,
  };
}

