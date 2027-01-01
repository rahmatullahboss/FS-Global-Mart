#!/usr/bin/env bash
set -euo pipefail

BACKUP_KEY="${1:?Usage: restore-from-r2.sh backups/pg19/YYYY/MM/DD/file.dump.zst.enc}"
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

aws s3 cp \
  "s3://${R2_PRIVATE_BUCKET}/${BACKUP_KEY}" \
  "$TMP_DIR/backup.enc" \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com"

openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY \
  -in "$TMP_DIR/backup.enc" \
  | zstd -d \
  | docker exec -i fs-postgres pg_restore \
    -U "${POSTGRES_USER}" -d "${TARGET_DB:-fs_global_mart_verify}" \
    --clean --if-exists --no-owner

echo "Restore verified cleanly into ${TARGET_DB:-fs_global_mart_verify}"
