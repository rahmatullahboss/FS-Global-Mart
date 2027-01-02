-- Admin Staff Accounts & Granular Permissions (RBAC)
ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS phone TEXT;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS use_custom_permissions BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS created_by TEXT;

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
