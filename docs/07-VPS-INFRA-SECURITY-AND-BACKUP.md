# 07 — VPS Infrastructure, Security & Automated R2 Backups

## 1. Docker Compose Stack (`infra/docker-compose.yml`)
- **`postgres`** (`postgres:19.0-alpine3.25`): Mounts persistent volume at `/var/lib/postgresql` (PostgreSQL 19 layout), bound only to `127.0.0.1:5432` (never publicly exposed), configured via `infra/postgres.conf`.
- **`meilisearch`** (`getmeili/meilisearch:v1.60`): RAM-capped (`MEILI_MAX_INDEXING_MEMORY`), bound only to `127.0.0.1:7700`.
- **`cloudflared`** (`cloudflare/cloudflared:2026.12.2`): Connects private internal services securely to Cloudflare Edge without exposing database or search ports to the public internet.

## 2. Application Security Hardening
- **Session Storage:** `sessions` stores only SHA-256 digests (`token_hash`) — never raw session tokens. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- **Admin Bootstrap Protection:** `POST /api/v1/admin/auth/setup` is rate-limited and strictly requires `X-Admin-Setup-Token` matching `ADMIN_SETUP_TOKEN` (minimum 16 chars), or initial admin creation via CLI `npm run admin:seed`.
- **Internal Docs & Infra Protection:** `/api/v1/docs` requires authenticated admin access and strictly blocks/excludes `infra/` files. All public `/docs` links have been removed from the storefront UI.
- **Public Order Tracking Guard:** `GET /api/v1/orders/track` requires both `orderNo` and normalized `phone` to prevent order enumeration, and `OrderTrackingView.tsx` no longer auto-fetches a hardcoded sample order.
- **IP Rate Limiting:** Safely trusts `CF-Connecting-IP` when `TRUST_PROXY=true` and persists buckets in PostgreSQL `rate_limit_buckets`.

## 3. Automated Encrypted Backups to Cloudflare R2
- **Backup Script (`infra/scripts/backup-to-r2.sh`):** Streams `pg_dump --format=custom`, encrypts with AES-256-CBC (PBKDF2) using `BACKUP_ENCRYPTION_PASSPHRASE`, uploads to private Cloudflare R2 bucket via AWS CLI (`--endpoint-url`), and prunes old snapshots.
- **Restore Script (`infra/scripts/restore-from-r2.sh`):** Downloads encrypted archive from R2, decrypts with OpenSSL, and restores via `pg_restore --clean --if-exists`.
- **Schedulers:**
  - Systemd service & daily timer: `infra/systemd/fs-backup.service` + `infra/systemd/fs-backup.timer` (03:15 AM BST / 21:15 UTC).
  - Cron alternative: `infra/cron/fs-backup.cron`.
