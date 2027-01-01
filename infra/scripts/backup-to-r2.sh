#!/usr/bin/env bash
set -euo pipefail

STAMP=$(date -u +"%Y/%m/%d/%H%M%S")
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

OUT_FILE="$TMP_DIR/fs_global_mart.dump.zst.enc"

docker exec fs-postgres pg_dump \
  -U "${POSTGRES_USER}" \
  -d fs_global_mart \
  --format=custom --no-owner \
  | zstd -T0 -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY \
  -out "$OUT_FILE"

aws s3 cp "$OUT_FILE" \
  "s3://${R2_PRIVATE_BUCKET}/backups/pg19/${STAMP}.dump.zst.enc" \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com"

echo "Encrypted PG19 backup uploaded to R2_PRIVATE: backups/pg19/${STAMP}.dump.zst.enc"
