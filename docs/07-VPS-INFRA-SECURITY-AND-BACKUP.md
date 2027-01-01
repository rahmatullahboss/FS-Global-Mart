# 07. Singapore VPS Infrastructure, Security & Backup Blueprint (PG19 / PG18+)

## 1. Recommended VPS Sizing (20,000–50,000 SKUs)
- **Region:** Singapore (`ap-southeast-1` / DigitalOcean SGP1 / Vultr SGP / Hetzner SIN)
- **Specs:** 4 vCPU, 8 GB RAM, 80 GB NVMe SSD (Ubuntu 24.04 LTS, Linux kernel 5.1+ for `io_uring`)
- **Firewall (UFW):** Default deny incoming; allow `22/tcp` (SSH key only, Fail2ban enabled). **Ports `5432` (PostgreSQL) and `7700` (Meilisearch) are NEVER publicly exposed.**

## 2. Memory Budget Allocation (8 GB VPS)
| Service | RAM Limit | Tuning Notes |
| --- | --- | --- |
| **PostgreSQL 19.0 (`postgres:19.0-alpine3.25`)** | `3.5 GB` | `shared_buffers = 2GB`, `effective_cache_size = 5GB`, `work_mem = 16MB`, `io_method = io_uring`, `default_toast_compression = lz4`, `jit = off`, `max_locks_per_transaction = 128` |
| **Meilisearch (`v1.60.2`)** | `2.0 GB` | `MEILI_MAX_INDEXING_MEMORY = 1Gb`, snapshot every 6h, persistent NVMe volume |
| **cloudflared (`2026.12.2`, HA x2)** | `256 MB` | Zero-inbound encrypted tunnel to Cloudflare Hyperdrive + Workers VPC |
| **OS / Page Cache** | `2.2 GB` | Kernel NVMe read caching & backup temp buffer |

## 3. Critical Docker Volume Layout (PostgreSQL 18 & 19)
Official `postgres:18` and `postgres:19` images mount the volume at **`/var/lib/postgresql`** (NOT `/var/lib/postgresql/data`). The cluster initializes inside `/var/lib/postgresql/19/docker` for clean in-place `pg_upgrade --link` transitions (`18 -> 19`). Never bump the image tag directly onto an older cluster volume without running `pg_upgrade` or dump/restore.

## 4. TLS 1.3 & Workers VPC Security
- Private CA + server certificate mounted into PostgreSQL (`ssl = on`, `ssl_min_protocol_version = 'TLSv1.3'`).
- `pg_hba.conf` enforces `hostssl` with `scram-sha-256` authentication.
- Meilisearch protected by 64-byte `MEILI_MASTER_KEY` stored only in VPS `.env` and Worker Secrets.
- Cloudflare Tunnel forwards privately into the internal Docker bridge network (`fs-postgres:5432`, `fs-meilisearch:7700`).

## 5. Automated Encrypted Backup & Verified Restore
- Cron (`02:30 AM BST / 20:30 UTC` daily) runs `infra/scripts/backup-to-r2.sh`:
  1. `pg_dump --format=custom --no-owner`
  2. Compress with `zstd -T0 -9`
  3. Encrypt with `openssl enc -aes-256-cbc -pbkdf2`
  4. Upload to **`R2_PRIVATE`** bucket under `backups/pg19/YYYY/MM/DD/dump.sql.zst.enc`
  5. Retain 30 daily + 12 monthly snapshots via R2 Lifecycle Policy.
- Monthly automated restore verification runs `infra/scripts/restore-from-r2.sh` into `fs_global_mart_verify`.
