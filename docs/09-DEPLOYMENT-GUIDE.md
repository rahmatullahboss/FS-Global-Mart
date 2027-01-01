# 09. Deployment Runbook — Singapore VPS (PG19) + Cloudflare Edge

## Step 1: Provision Singapore VPS & Lock Down Firewall
```bash
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw enable
# Never open 5432 (PostgreSQL) or 7700 (Meilisearch) to the public internet.
```

## Step 2: Generate Private TLS Certs & Start Docker Stack (`postgres:19-alpine`)
```bash
mkdir -p infra/certs
openssl req -x509 -newkey rsa:4096 -days 825 -nodes \
  -keyout infra/certs/server.key -out infra/certs/server.crt \
  -subj "/CN=postgres.internal.fsglobalmart.com"
chmod 600 infra/certs/server.key
docker compose -f infra/docker-compose.yml up -d
```

Confirm PG19 Asynchronous I/O and `uuidv7()`:
```sql
SHOW io_method;       -- expected: io_uring
SELECT uuidv7();      -- native PG18/PG19 time-ordered UUID
```

## Step 3: Bind Cloudflare Tunnel, Hyperdrive & Workers VPC
```bash
# 1. Create R2 buckets (public media + private backups/invoices)
wrangler r2 bucket create fs-media-public
wrangler r2 bucket create fs-private-vault

# 2. Create KV & Queues
wrangler kv namespace create KV_RISK_CACHE
wrangler queues create fs-domain-events

# 3. Create Hyperdrive over private VPC TCP Service (Postgres 19 TLS)
# Driver requirement: node-postgres (pg >= 8.16.3), compatibility_date >= 2026-08-04
wrangler hyperdrive create fs-pg19-prod \
  --connection-string="postgres://fs_app:<STRONG_PASSWORD>@postgres.internal:5432/fs_global_mart?sslmode=require"

# 4. Copy infra/wrangler.api.example.jsonc -> apps/api/wrangler.jsonc and fill IDs
```

## Step 4: Set Worker Secrets & Deploy Zero-Downtime
```bash
wrangler secret put MASTER_KEY_B64
wrangler secret put JWT_PRIVATE_KEY
wrangler secret put MEILI_MASTER_KEY
wrangler secret put STEADFAST_API_KEY
wrangler secret put BKASH_APP_SECRET
wrangler secret put META_CAPI_TOKEN
wrangler deploy --config apps/api/wrangler.jsonc
wrangler deploy --config apps/web/wrangler.jsonc
```

## Step 5: Automated Daily Encrypted Backup to `R2_PRIVATE`
```bash
0 20 * * * /opt/fsglobalmart/infra/scripts/backup-to-r2.sh >> /var/log/fs-backup.log 2>&1
```
Validate `/api/v1/readyz` returns HTTP 200 confirming PostgreSQL 19 `SELECT 1`, Meilisearch `/health`, and R2 connectivity.
