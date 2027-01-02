import type { Pool } from 'pg';

let schemaEnsured = false;
let ensurePromise: Promise<void> | null = null;

/**
 * Idempotently ensures additive v1 & v2 (staff RBAC) columns & indexes exist on PostgreSQL
 * (including production databases behind Cloudflare Hyperdrive).
 * Deduplicates concurrent cold-start calls and resets on failure.
 */
export async function ensureAdditiveSchema(pool: Pool): Promise<void> {
  if (schemaEnsured) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    await pool.query(`
      ALTER TABLE product_variants
        ADD COLUMN IF NOT EXISTS barcode TEXT;
    `);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS product_variants_barcode_uidx
        ON product_variants (barcode)
        WHERE barcode IS NOT NULL AND barcode <> '';
    `);
    await pool.query(`
      ALTER TABLE contact_inquiries
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS phone TEXT;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS use_custom_permissions BOOLEAN NOT NULL DEFAULT false;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS created_by TEXT;
    `);
    await pool.query(`
      ALTER TABLE admin_users
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);
    await pool.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS customer_id TEXT;
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS orders_customer_id_created_idx
        ON orders (customer_id, created_at);
    `);
    await pool
      .query(
        `INSERT INTO schema_migrations (filename)
         VALUES ('0001_admin_v1_barcode_and_inquiries.sql'), ('0002_admin_staff_permissions.sql'), ('0003_storefront_customer_orders.sql')
         ON CONFLICT (filename) DO NOTHING`
      )
      .catch(() => {
        // Ignore if schema_migrations table has not been initialized yet
      });
    schemaEnsured = true;
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });

  return ensurePromise;
}
