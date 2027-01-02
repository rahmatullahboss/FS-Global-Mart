-- Link orders to authenticated customers (Google/Email/Phone accounts)
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS customer_id TEXT;

CREATE INDEX IF NOT EXISTS orders_customer_id_created_idx
  ON orders (customer_id, created_at);
