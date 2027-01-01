#!/usr/bin/env bash
set -euo pipefail

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY is required}"
: "${R2_PRIVATE_BUCKET:?R2_PRIVATE_BUCKET is required}"
: "${CF_ACCOUNT_ID:?CF_ACCOUNT_ID is required}"

PG_CONTAINER="${PG_CONTAINER:-fs-postgres}"
PG_DATABASE="${PG_DATABASE:-fs_global_mart}"
STAMP="$(date -u +"%Y/%m/%d/%H%M%S")"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

OUT_FILE="$TMP_DIR/${PG_DATABASE}.dump.zst.enc"
SHA_FILE="$TMP_DIR/${PG_DATABASE}.dump.zst.enc.sha256"

docker exec "$PG_CONTAINER" pg_dump \
  -U "${POSTGRES_USER}" \
  -d "${PG_DATABASE}" \
  --format=custom --no-owner \
  | zstd -T0 -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_ENCRYPTION_KEY \
  -out "$OUT_FILE"

sha256sum "$OUT_FILE" | awk '{print $1}' > "$SHA_FILE"

aws s3 cp "$OUT_FILE" \
  "s3://${R2_PRIVATE_BUCKET}/backups/pg19/${STAMP}.dump.zst.enc" \
  --region auto \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com"

aws s3 cp "$SHA_FILE" \
  "s3://${R2_PRIVATE_BUCKET}/backups/pg19/${STAMP}.dump.zst.enc.sha256" \
  --region auto \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com"

echo "Encrypted PG19 backup uploaded to R2_PRIVATE: backups/pg19/${STAMP}.dump.zst.enc"
